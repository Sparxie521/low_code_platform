import type { Prisma, TransferRequest } from '@prisma/client';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

const TRANSFER_TTL_MS = 24 * 60 * 60 * 1000; // 需求：24 小时未接受退回原审批人

@Injectable()
export class TransfersService implements OnModuleInit, OnModuleDestroy {
  private sweepTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  onModuleInit() {
    // 每分钟兜底扫描一次，避免没人打开待办时超时转交一直不退回
    this.sweepTimer = setInterval(() => {
      void this.expireOverdue();
    }, 60_000);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  async create(
    taskId: number,
    targetUser: string,
    fromUser: string | undefined,
    reason?: string,
  ) {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new ApiError('TASK_NOT_FOUND');
    if (task.status === 'PENDING_TRANSFER') {
      throw new ApiError('TASK_STATE_CONFLICT', '该任务已在转交等待接受中');
    }
    if (task.status !== 'PENDING') {
      throw new ApiError('TASK_ALREADY_COMPLETED', '该任务已处理，不能转交');
    }
    const actor = await this.accounts.requireUser(fromUser || task.assignee);
    if (actor.username !== task.assignee) {
      throw new ApiError('TASK_NOT_ASSIGNEE', '只有当前审批人可以转交任务');
    }
    const target = await this.accounts.requireUser(targetUser);
    if (target.username === task.assignee) {
      throw new ApiError('VALIDATION_ERROR', '不能转交给自己', [
        { field: 'targetUser', reason: '目标不能与当前审批人相同' },
      ]);
    }
    await this.assertTargetEligible(actor, target);

    const pending = await this.prisma.transferRequest.findFirst({
      where: { taskId, status: 'PENDING' },
    });
    if (pending)
      throw new ApiError(
        'TASK_STATE_CONFLICT',
        '该任务已有一条待接受的转交申请',
      );

    const expiresAt = new Date(Date.now() + TRANSFER_TTL_MS);
    const created = await this.mutateTransfer(async (tx) => {
      const request = await tx.transferRequest.create({
        data: {
          taskId,
          fromUser: actor.username,
          toUser: target.username,
          reason: reason ?? null,
          expiresAt,
        },
      });
      await tx.task.update({
        where: { id: taskId, status: 'PENDING', assignee: actor.username },
        data: { status: 'PENDING_TRANSFER' },
      });
      return request;
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'TRANSFER_CREATE',
        objectType: 'task',
        objectId: String(taskId),
        detail: { toUser: target.username, expiresAt, reason: reason ?? null },
      },
    });
    return {
      message: '转交申请已发出，等待对方接受',
      transferId: created.id,
      taskId,
      toUser: target.username,
      expiresAt: created.expiresAt.toISOString(),
    };
  }

  async inbox(userId: string | undefined) {
    const user = await this.accounts.requireUser(userId);
    await this.expireOverdue();
    const requests = await this.prisma.transferRequest.findMany({
      where: { toUser: user.username, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    const taskIds = requests.map((r) => r.taskId);
    const tasks = await this.prisma.task.findMany({
      where: { id: { in: taskIds } },
    });
    const instances = await this.prisma.flowInstance.findMany({
      where: { id: { in: tasks.map((t) => t.instanceId) } },
    });
    return requests.map((request) => ({
      ...request,
      task: tasks.find((t) => t.id === request.taskId) ?? null,
      instance:
        instances.find(
          (i) =>
            i.id === tasks.find((t) => t.id === request.taskId)?.instanceId,
        ) ?? null,
    }));
  }

  async accept(actorRef: string | undefined, transferId: number) {
    const actor = await this.accounts.requireUser(actorRef);
    const request = await this.prisma.transferRequest.findUnique({
      where: { id: transferId },
    });
    if (!request) throw new ApiError('RESOURCE_NOT_FOUND', '转交记录不存在');
    if (request.toUser !== actor.username) {
      throw new ApiError('FORBIDDEN', '只有被转交人可以接受该任务');
    }
    if (request.status !== 'PENDING') {
      throw new ApiError(
        'TRANSFER_STATE_CONFLICT',
        '该转交已处理，不能重复接受',
      );
    }
    const now = new Date();
    if (request.expiresAt <= now) {
      await this.expireOne(request, now);
      throw new ApiError('TRANSFER_EXPIRED', '转交已超时，任务已退回原审批人');
    }

    // R09：接受时重新校验接收人资格（发起后接收人可能被改部门/降为普通用户）
    const from = await this.accounts.requireUser(request.fromUser);
    await this.assertTargetEligible(from, actor);

    const task = await this.prisma.task.findUnique({
      where: { id: request.taskId },
    });
    if (!task || task.status !== 'PENDING_TRANSFER') {
      throw new ApiError(
        'TRANSFER_STATE_CONFLICT',
        '原任务状态已变化，无法接受',
      );
    }

    const result = await this.mutateTransfer(async (tx) => {
      await tx.transferRequest.update({
        where: { id: request.id, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'ACCEPTED', respondedAt: new Date() },
      });
      return tx.task.update({
        where: { id: request.taskId, status: 'PENDING_TRANSFER' },
        data: {
          assignee: actor.username,
          originAssignee: request.fromUser,
          status: 'PENDING',
        },
      });
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'TRANSFER_ACCEPT',
        objectType: 'task',
        objectId: String(request.taskId),
        detail: { fromUser: request.fromUser, toUser: actor.username },
      },
    });
    return { message: '已接受转交，任务归属已转移', task: result };
  }

  async reject(actorRef: string | undefined, transferId: number) {
    const actor = await this.accounts.requireUser(actorRef);
    const request = await this.prisma.transferRequest.findUnique({
      where: { id: transferId },
    });
    if (!request) throw new ApiError('RESOURCE_NOT_FOUND', '转交记录不存在');
    if (request.toUser !== actor.username) {
      throw new ApiError('FORBIDDEN', '只有被转交人可以拒绝该任务');
    }
    if (request.status !== 'PENDING') {
      throw new ApiError(
        'TRANSFER_STATE_CONFLICT',
        '该转交已处理，不能重复拒绝',
      );
    }
    const result = await this.mutateTransfer(async (tx) => {
      await tx.transferRequest.update({
        where: { id: request.id, status: 'PENDING' },
        data: { status: 'REJECTED', respondedAt: new Date() },
      });
      return tx.task.update({
        where: { id: request.taskId, status: 'PENDING_TRANSFER' },
        data: { assignee: request.fromUser, status: 'PENDING' },
      });
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'TRANSFER_REJECT',
        objectType: 'task',
        objectId: String(request.taskId),
        detail: { fromUser: request.fromUser, toUser: actor.username },
      },
    });
    return { message: '已拒绝转交，任务退回原审批人', task: result };
  }

  /** 惰性清理超时转交：把任务退回原审批人，不产生任何下游待办。 */
  private async mutateTransfer<T>(
    execute: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.prisma.$transaction(execute);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new ApiError('TRANSFER_STATE_CONFLICT', '转交或任务状态已变化');
      }
      throw error;
    }
  }

  async expireOverdue() {
    const now = new Date();
    const overdue = await this.prisma.transferRequest.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now } },
    });
    let expired = 0;
    for (const request of overdue) {
      expired += await this.expireOne(request, now);
    }
    return { expired };
  }

  private async expireOne(request: TransferRequest, now: Date) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.transferRequest.updateMany({
        where: { id: request.id, status: 'PENDING', expiresAt: { lte: now } },
        data: { status: 'EXPIRED', respondedAt: now },
      });
      if (result.count === 0) return 0;

      await tx.task.updateMany({
        where: { id: request.taskId, status: 'PENDING_TRANSFER' },
        data: { assignee: request.fromUser, status: 'PENDING' },
      });
      await tx.auditLog.create({
        data: {
          actorId: 'system',
          action: 'TRANSFER_EXPIRED',
          objectType: 'task',
          objectId: String(request.taskId),
          detail: {
            fromUser: request.fromUser,
            toUser: request.toUser,
            expiresAt: request.expiresAt.toISOString(),
          },
          createdAt: now,
        },
      });
      return result.count;
    });
  }

  /** 转交对象资格：本部门人员，或管理员/审批人角色。 */
  private async assertTargetEligible(
    from: { username: string; departmentId: number | null },
    target: { username: string; role: string; departmentId: number | null },
  ) {
    const allowedRoles = new Set(
      (process.env.TRANSFER_ALLOWED_ROLES || 'approver,admin')
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean),
    );
    const sameDepartment =
      from.departmentId !== null &&
      target.departmentId !== null &&
      from.departmentId === target.departmentId;
    if (sameDepartment || allowedRoles.has(target.role)) return;
    throw new ApiError('FORBIDDEN', '转交对象不在允许范围内', [
      {
        field: 'targetUser',
        reason: `${target.username} 既不是同部门人员，也不是允许角色（${[...allowedRoles].join('/')}）`,
      },
    ]);
  }
}
