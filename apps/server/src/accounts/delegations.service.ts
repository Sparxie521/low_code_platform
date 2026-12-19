import { Injectable } from '@nestjs/common';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

export interface DelegationInput {
  principalId?: string;
  agentId?: string;
  scope?: string;
  startAt?: string;
  endAt?: string;
}

@Injectable()
export class DelegationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async create(actorRef: string | undefined, input: DelegationInput) {
    const principal = await this.accounts.requireUser(
      input.principalId || actorRef,
    );
    const actor = await this.accounts.requireUser(
      actorRef || input.principalId,
    );
    if (principal.id !== actor.id && actor.role !== 'admin') {
      throw new ApiError('FORBIDDEN', '只能为本人设置代理，管理员可代设');
    }
    if (!input.agentId) {
      throw new ApiError('VALIDATION_ERROR', '代理人不能为空', [
        { field: 'agentId', reason: '必填' },
      ]);
    }
    const agent = await this.accounts.requireUser(input.agentId);
    if (agent.id === principal.id) {
      throw new ApiError('VALIDATION_ERROR', '不能把任务代理给自己', [
        { field: 'agentId', reason: '代理人不能与授权人相同' },
      ]);
    }

    const startAt = input.startAt ? new Date(input.startAt) : new Date();
    const endAt = input.endAt ? new Date(input.endAt) : null;
    if (
      !endAt ||
      Number.isNaN(startAt.getTime()) ||
      Number.isNaN(endAt.getTime())
    ) {
      throw new ApiError('VALIDATION_ERROR', '代理时间不合法', [
        {
          field: 'endAt',
          reason: 'startAt/endAt 必须是合法时间，且 endAt 必填',
        },
      ]);
    }
    if (endAt <= startAt) {
      throw new ApiError('VALIDATION_ERROR', '代理结束时间必须晚于开始时间', [
        { field: 'endAt', reason: 'endAt 必须大于 startAt' },
      ]);
    }
    if (endAt <= new Date()) {
      throw new ApiError('VALIDATION_ERROR', '代理结束时间必须晚于当前时间', [
        { field: 'endAt', reason: '不能设置已过期的代理' },
      ]);
    }

    const scope = (input.scope || 'ALL').trim();
    if (!/^(ALL|flow:\d+|node:[\w-]+)$/.test(scope)) {
      throw new ApiError('VALIDATION_ERROR', '代理范围不合法', [
        {
          field: 'scope',
          reason: '只支持 ALL / flow:<流程ID> / node:<节点ID>',
        },
      ]);
    }

    await this.assertResponsibleApprover(principal.id);
    await this.assertNoChainOrCycle(principal.username, agent.username);

    const created = await this.prisma.delegation.create({
      data: {
        principalId: principal.username,
        agentId: agent.username,
        scope,
        startAt,
        endAt,
        createdBy: actor.username,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'DELEGATION_CREATE',
        objectType: 'delegation',
        objectId: String(created.id),
        detail: {
          principalId: principal.username,
          agentId: agent.username,
          scope,
          startAt,
          endAt,
        },
      },
    });
    return created;
  }

  async list(query: { principalId?: string; agentId?: string }) {
    await this.expireOverdue();
    return this.prisma.delegation.findMany({
      where: {
        ...(query.principalId ? { principalId: query.principalId } : {}),
        ...(query.agentId ? { agentId: query.agentId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revoke(actorRef: string | undefined, id: number) {
    const actor = await this.accounts.requireUser(actorRef);
    const delegation = await this.prisma.delegation.findUnique({
      where: { id },
    });
    if (!delegation) throw new ApiError('RESOURCE_NOT_FOUND', '代理记录不存在');
    if (delegation.principalId !== actor.username && actor.role !== 'admin') {
      throw new ApiError('FORBIDDEN', '只有授权人或管理员可以撤销代理');
    }
    if (delegation.status !== 'ACTIVE') {
      return { message: '代理已不是生效状态', status: delegation.status };
    }
    const updated = await this.prisma.delegation.update({
      where: { id },
      data: { status: 'REVOKED' },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'DELEGATION_REVOKE',
        objectType: 'delegation',
        objectId: String(id),
        detail: {
          principalId: delegation.principalId,
          agentId: delegation.agentId,
        },
      },
    });
    return updated;
  }

  /** 审批时判断 operator 是否是该任务原审批人的有效代理人。 */
  async findActiveDelegate(
    principalId: string,
    operatorId: string,
    flowId: number,
    nodeId: string,
  ) {
    await this.expireOverdue();
    const now = new Date();
    const scopes = ['ALL', `flow:${flowId}`, `node:${nodeId}`];
    return this.prisma.delegation.findFirst({
      where: {
        principalId,
        agentId: operatorId,
        status: 'ACTIVE',
        scope: { in: scopes },
        startAt: { lte: now },
        endAt: { gte: now },
      },
    });
  }

  /**
   * 返回该授权关系的最新记录（含 EXPIRED / REVOKED），
   * 用于区分“根本没有代理”与“代理存在但已失效”（H11 PROXY_GRANT_EXPIRED）。
   */
  async findDelegateRecord(
    principalId: string,
    operatorId: string,
    flowId: number,
    nodeId: string,
  ) {
    await this.expireOverdue();
    const scopes = ['ALL', `flow:${flowId}`, `node:${nodeId}`];
    return this.prisma.delegation.findFirst({
      where: { principalId, agentId: operatorId, scope: { in: scopes } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async expireOverdue() {
    return this.prisma.delegation.updateMany({
      where: { status: 'ACTIVE', endAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }

  private async assertResponsibleApprover(userId: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError('UNAUTHENTICATED', '授权人不存在');
    const pending = await this.prisma.task.count({
      where: { assignee: user.username, status: 'PENDING' },
    });
    if (user.role !== 'approver' && user.role !== 'admin' && pending === 0) {
      throw new ApiError('FORBIDDEN', '只有任务/流程责任审批人可以设置代理');
    }
  }

  private async assertNoChainOrCycle(principalId: string, agentId: string) {
    const active = await this.prisma.delegation.findMany({
      where: { status: 'ACTIVE', endAt: { gt: new Date() } },
      select: { principalId: true, agentId: true },
    });
    // 代理链：已经有人把权限代理给 principal，则 principal 不能再转授权
    const chained = active.some((d) => d.agentId === principalId);
    if (chained) {
      throw new ApiError(
        'FORBIDDEN',
        '不允许代理链：当前用户本身是他人代理人',
        [
          {
            field: 'principalId',
            reason: `${principalId} 已是他人代理，不能再向下代理`,
          },
        ],
      );
    }
    // 循环代理：从新代理人出发沿现有代理关系走，若能回到 principal 即构成环
    const edges = new Map<string, string[]>();
    for (const d of active) {
      const list = edges.get(d.principalId) ?? [];
      list.push(d.agentId);
      edges.set(d.principalId, list);
    }
    const stack = [agentId];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === principalId) {
        throw new ApiError('FORBIDDEN', '不允许循环代理', [
          {
            field: 'agentId',
            reason: `${principalId} → ${agentId} 会形成代理环`,
          },
        ]);
      }
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of edges.get(current) ?? []) stack.push(next);
    }
  }
}
