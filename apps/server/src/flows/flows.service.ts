import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../common/api-error';
import {
  assertValidFlowDsl,
  assertValidFormDsl,
  checksumOf,
  validateFlowDsl,
} from '../common/dsl-validator';
import { insertFormDraft } from '../forms/forms.service';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';

interface FlowInput {
  name?: string;
  formRef?: number;
  dslJson?: Record<string, unknown>;
  clientMutationId?: string;
  lockToken?: string;
  baseRevision?: number;
  /** 兼容前端直接提交整份 FlowDSL：{ id, name, version, nodes, edges } */
  id?: unknown;
  version?: unknown;
  nodes?: unknown;
  edges?: unknown;
}

export interface ApplicationDraftInput {
  name?: string;
  formDsl?: Prisma.InputJsonObject;
  flowDsl?: Prisma.InputJsonObject;
  clientMutationId?: string;
}

async function insertFlowDraft(
  tx: Prisma.TransactionClient,
  name: string,
  formRef: number,
  dsl: Prisma.InputJsonObject,
  createdBy: string,
  checksum: string,
) {
  const flow = await tx.flowDefinition.create({
    data: { name, formRef, dslJson: dsl, createdBy },
  });
  await tx.flowVersion.create({
    data: {
      flowId: flow.id,
      version: flow.version,
      dslJson: dsl,
      checksum,
      createdBy,
    },
  });
  return { ...flow, revision: flow.version, checksum };
}

@Injectable()
export class FlowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: LocksService,
    private readonly idempotency: IdempotencyService,
    private readonly accounts: AccountsService,
  ) {}

  async create(actorRef: string | undefined, data: FlowInput) {
    const dslJson = this.extractDsl(data);
    if (!dslJson) {
      throw new ApiError('VALIDATION_ERROR', '缺少流程 DSL', [
        {
          field: 'dslJson',
          reason: '请传 dslJson，或直接提交包含 nodes/edges 的整份 FlowDSL',
        },
      ]);
    }
    const name =
      typeof data.name === 'string' && data.name.trim()
        ? data.name.trim()
        : typeof data.id === 'string' && data.id.trim()
          ? data.id.trim()
          : '未命名流程';
    // 前端只提交 FlowDSL 时可能没有 formRef；先存 0，发布时再要求 formId。
    const formRef = typeof data.formRef === 'number' ? data.formRef : 0;
    const actor = await this.accounts.requireUser(actorRef);
    const dsl = JSON.parse(JSON.stringify(dslJson));
    const validation = validateFlowDsl(dsl);
    if (!validation.valid) {
      throw new ApiError(
        'INVALID_DSL',
        '流程 DSL 校验不通过',
        validation.errors,
      );
    }
    const checksum = checksumOf(dsl);

    return this.idempotency.run({
      key: data.clientMutationId,
      scope: 'flows.create',
      body: { name, formRef, dsl, createdBy: actor.username },
      execute: (tx) =>
        insertFlowDraft(tx, name, formRef, dsl, actor.username, checksum),
    });
  }

  async createApplication(
    actorRef: string | undefined,
    data: ApplicationDraftInput,
  ) {
    const actor = await this.accounts.requireUser(actorRef);
    const name = typeof data?.name === 'string' ? data.name.trim() : '';
    const formDsl = data?.formDsl;
    const flowDsl = data?.flowDsl;
    if (!name || !formDsl || !flowDsl) {
      throw new ApiError('VALIDATION_ERROR', '应用名称、表单和流程均为必填');
    }
    assertValidFormDsl(formDsl);
    assertValidFlowDsl(flowDsl);
    const formChecksum = checksumOf(formDsl);
    const flowChecksum = checksumOf(flowDsl);
    return this.idempotency.run({
      key: data.clientMutationId,
      scope: 'flows.createApplication',
      body: { name, formDsl, flowDsl, createdBy: actor.username },
      execute: async (tx) => {
        const form = await insertFormDraft(
          tx,
          name,
          formDsl,
          actor.username,
          formChecksum,
        );
        const flow = await insertFlowDraft(
          tx,
          name,
          form.id,
          flowDsl,
          actor.username,
          flowChecksum,
        );
        return {
          formId: form.id,
          formRevision: form.version,
          flowId: flow.id,
          name,
        };
      },
    });
  }

  findAll() {
    return this.prisma.flowDefinition.findMany({
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findOne(id: number) {
    const flow = await this.prisma.flowDefinition.findUnique({ where: { id } });
    if (!flow) throw new ApiError('FLOW_NOT_FOUND');
    const versions = await this.prisma.flowVersion.findMany({
      where: { flowId: id },
      orderBy: { version: 'desc' },
      take: 20,
    });
    return {
      ...flow,
      revision: flow.version,
      versions: versions.map((v) => ({
        version: v.version,
        checksum: v.checksum,
        createdAt: v.createdAt,
      })),
    };
  }

  async update(actorRef: string | undefined, id: number, data: FlowInput) {
    const actor = await this.accounts.requireUser(actorRef);
    const existing = await this.prisma.flowDefinition.findUnique({
      where: { id },
    });
    if (!existing) throw new ApiError('FLOW_NOT_FOUND');
    this.assertCanEdit(actor, existing.createdBy);

    if (data.lockToken)
      await this.locks.assertHeld('flow', id, actor.username, data.lockToken);
    if (
      data.baseRevision !== undefined &&
      data.baseRevision !== existing.version
    ) {
      throw new ApiError(
        'REVISION_CONFLICT',
        '版本已过期，请基于最新版本重新保存',
        [
          {
            field: 'baseRevision',
            reason: `提交版本 ${data.baseRevision}，当前版本 ${existing.version}`,
          },
        ],
      );
    }

    let dsl: Record<string, unknown> | undefined;
    const incomingDsl = this.extractDsl(data);
    if (incomingDsl) {
      dsl = JSON.parse(JSON.stringify(incomingDsl));
      const validation = validateFlowDsl(dsl);
      if (!validation.valid) {
        throw new ApiError(
          'INVALID_DSL',
          '流程 DSL 校验不通过',
          validation.errors,
        );
      }
    }
    const checksum = dsl ? checksumOf(dsl) : undefined;
    const nextName =
      typeof data.name === 'string' && data.name.trim()
        ? data.name.trim()
        : undefined;
    const nextFormRef =
      typeof data.formRef === 'number' ? data.formRef : undefined;

    return this.idempotency.run({
      key: data.clientMutationId,
      scope: 'flows.update',
      body: {
        id,
        name: nextName,
        formRef: nextFormRef,
        dsl,
        baseRevision: data.baseRevision,
      },
      execute: async (tx) => {
        const updated = await tx.flowDefinition.update({
          where: { id },
          data: {
            ...(nextName !== undefined ? { name: nextName } : {}),
            ...(nextFormRef !== undefined ? { formRef: nextFormRef } : {}),
            ...(dsl !== undefined
              ? { dslJson: dsl as never, version: { increment: 1 } }
              : {}),
          },
        });
        if (dsl !== undefined && checksum) {
          await tx.flowVersion.upsert({
            where: { flowId_version: { flowId: id, version: updated.version } },
            create: {
              flowId: id,
              version: updated.version,
              dslJson: dsl as never,
              checksum,
              createdBy: actor.username,
            },
            update: {},
          });
        }
        return {
          id: updated.id,
          revision: updated.version,
          serverTime: Date.now(),
          checksum,
        };
      },
    });
  }

  async remove(actorRef: string | undefined, id: number) {
    const actor = await this.accounts.requireUser(actorRef);
    const flow = await this.prisma.flowDefinition.findUnique({ where: { id } });
    if (!flow) throw new ApiError('FLOW_NOT_FOUND');
    this.assertCanEdit(actor, flow.createdBy);
    const published = await this.prisma.publishedVersion.count({
      where: { flowId: id },
    });
    if (published > 0) {
      throw new ApiError('VERSION_CONFLICT', '该流程已有发布版本，不能删除', [
        { field: 'id', reason: `存在 ${published} 个发布版本引用` },
      ]);
    }
    const instances = await this.prisma.flowInstance.count({
      where: { flowDefId: id },
    });
    if (instances > 0) {
      throw new ApiError('VERSION_CONFLICT', '该流程已有运行实例，不能删除', [
        { field: 'id', reason: `存在 ${instances} 个流程实例` },
      ]);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.flowVersion.deleteMany({ where: { flowId: id } });
      await tx.flowDefinition.delete({ where: { id } });
    });
    return { message: '删除成功' };
  }

  async lockFlow(actorRef: string | undefined, id: number, sessionId?: string) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.acquire('flow', id, actor.username, sessionId);
  }

  async renewLock(
    actorRef: string | undefined,
    id: number,
    token: string,
    sessionId?: string,
  ) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.renew('flow', id, actor.username, token, sessionId);
  }

  async unlock(actorRef: string | undefined, id: number, token?: string) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.release('flow', id, actor.username, token);
  }

  /**
   * 兼容两种前端提交方式：
   * 1. 标准方式：{ name, formRef, dslJson }
   * 2. 设计器方式：整份 FlowDSL { id, name, version, nodes, edges }
   */
  private extractDsl(data: FlowInput): Record<string, unknown> | undefined {
    if (data?.dslJson && typeof data.dslJson === 'object') {
      return data.dslJson;
    }
    if (Array.isArray(data?.nodes) || Array.isArray(data?.edges)) {
      return {
        ...(data.id !== undefined ? { id: data.id } : {}),
        ...(typeof data.name === 'string' ? { name: data.name } : {}),
        ...(data.version !== undefined ? { version: data.version } : {}),
        nodes: Array.isArray(data.nodes) ? data.nodes : [],
        edges: Array.isArray(data.edges) ? data.edges : [],
      };
    }
    return undefined;
  }

  private assertCanEdit(
    actor: { username: string; role: string },
    createdBy: string | null,
  ) {
    if (actor.role === 'admin') return;
    if (!createdBy || createdBy === actor.username) return;
    throw new ApiError('FORBIDDEN', '只有创建者或管理员可以修改该流程');
  }
}
