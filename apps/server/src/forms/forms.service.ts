import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../common/api-error';
import { assertValidFormDsl, checksumOf } from '../common/dsl-validator';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';

interface CreateFormInput {
  name: string;
  dslJson: Record<string, unknown>;
  clientMutationId?: string;
}

interface UpdateFormInput {
  name?: string;
  dslJson?: Record<string, unknown>;
  lockToken?: string;
  /** 与 baseRevision 等价（前端旧字段名，R02 兼容） */
  revision?: number;
  baseRevision?: number;
  clientMutationId?: string;
}

interface SaveDraftInput {
  fields: unknown[];
  timestamp: number;
  formId?: number;
  clientMutationId?: string;
  lockToken?: string;
  /** 与 baseRevision 等价（前端旧字段名，R02 兼容） */
  revision?: number;
  baseRevision?: number;
}

export async function insertFormDraft(
  tx: Prisma.TransactionClient,
  name: string,
  dsl: Prisma.InputJsonObject,
  createdBy: string,
  checksum: string,
) {
  const form = await tx.formDefinition.create({
    data: { name, dslJson: dsl, createdBy },
  });
  await tx.formVersion.create({
    data: {
      formId: form.id,
      version: form.version,
      dslJson: dsl,
      checksum,
      createdBy,
    },
  });
  return form;
}

@Injectable()
export class FormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: LocksService,
    private readonly idempotency: IdempotencyService,
    private readonly accounts: AccountsService,
  ) {}

  async create(actorRef: string | undefined, data: CreateFormInput) {
    if (!data?.name || !data.name.trim()) {
      throw new ApiError('VALIDATION_ERROR', '表单名称不能为空', [
        { field: 'name', reason: '必填' },
      ]);
    }
    if (!data.dslJson || typeof data.dslJson !== 'object') {
      throw new ApiError('VALIDATION_ERROR', '缺少表单 DSL', [
        { field: 'dslJson', reason: '必须是对象' },
      ]);
    }
    const actor = await this.accounts.requireUser(actorRef);
    const dsl = JSON.parse(JSON.stringify(data.dslJson));
    assertValidFormDsl(dsl);
    const checksum = checksumOf(dsl);

    const result = await this.idempotency.run({
      key: data.clientMutationId,
      scope: 'forms.create',
      body: { name: data.name, dsl, checksum, createdBy: actor.username },
      execute: async (tx) => {
        const form = await insertFormDraft(
          tx,
          data.name.trim(),
          dsl,
          actor.username,
          checksum,
        );
        return {
          id: form.id,
          revision: form.version,
          serverTime: Date.now(),
          checksum,
        };
      },
    });
    return result;
  }

  async findAll() {
    const forms = await this.prisma.formDefinition.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    return forms.map((f) => ({
      id: f.id,
      name: f.name,
      dslJson: f.dslJson,
      revision: f.version,
      version: f.version,
      status: f.status,
      createdBy: f.createdBy,
      updatedAt: f.updatedAt,
    }));
  }

  async findOne(id: number) {
    const form = await this.prisma.formDefinition.findUnique({ where: { id } });
    if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
    const versions = await this.prisma.formVersion.findMany({
      where: { formId: id },
      orderBy: { version: 'desc' },
      take: 20,
    });
    return {
      ...form,
      revision: form.version,
      versions: versions.map((v) => ({
        version: v.version,
        checksum: v.checksum,
        createdAt: v.createdAt,
      })),
    };
  }

  async update(
    actorRef: string | undefined,
    id: number,
    data: UpdateFormInput,
  ) {
    const actor = await this.accounts.requireUser(actorRef);
    const existing = await this.prisma.formDefinition.findUnique({
      where: { id },
    });
    if (!existing) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
    this.assertCanEdit(actor, existing.createdBy);

    // RT-02：响应丢失后的同键重试——先查已完成的幂等回执；命中则直接回放原结果，
    // 不再因旧 baseRevision / 已释放锁误报 409/423（首次请求仍走下面的锁与版本强校验）。
    let dsl: Record<string, unknown> | undefined;
    if (data.dslJson !== undefined) {
      dsl = JSON.parse(JSON.stringify(data.dslJson));
    }
    const earlyBaseRevision = data.baseRevision ?? data.revision;
    if (earlyBaseRevision !== undefined) {
      const replay = await this.idempotency.findCompleted<{
        id: number;
        revision: number;
        serverTime: number;
        checksum?: string;
      }>(data.clientMutationId, 'forms.update', {
        id,
        name: data.name,
        dsl,
        baseRevision: earlyBaseRevision,
      });
      if (replay.hit && replay.response) return replay.response;
    }

    // R02：保存链路强制校验编辑锁与版本号（不再“带 token 才查”）
    if (!data.lockToken?.trim()) {
      throw new ApiError('EDIT_LOCK_INVALID', '未持有编辑锁，不能保存', [
        {
          field: 'lockToken',
          reason:
            '保存必须携带当前持有的编辑锁 token（POST /api/forms/:id/lock 获取）',
        },
      ]);
    }
    await this.locks.assertHeld('form', id, actor.username, data.lockToken);
    const baseRevision = data.baseRevision ?? data.revision;
    if (baseRevision === undefined) {
      throw new ApiError('VALIDATION_ERROR', '保存必须携带 baseRevision', [
        {
          field: 'baseRevision',
          reason: '缺少版本号，无法判断是否基于最新版本保存',
        },
      ]);
    }
    if (baseRevision !== existing.version) {
      throw new ApiError(
        'REVISION_CONFLICT',
        '版本已过期，请基于最新版本重新保存',
        [
          {
            field: 'baseRevision',
            reason: `提交版本 ${baseRevision}，当前版本 ${existing.version}`,
            suggestion: '请刷新取回最新版本后重试',
          },
        ],
      );
    }

    if (dsl !== undefined) {
      assertValidFormDsl(dsl);
    }
    const checksum = dsl ? checksumOf(dsl) : undefined;

    return this.idempotency.run({
      key: data.clientMutationId,
      scope: 'forms.update',
      body: { id, name: data.name, dsl, baseRevision },
      execute: async (tx) => {
        const updated = await tx.formDefinition.update({
          where: { id },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(dsl !== undefined
              ? { dslJson: dsl as never, version: { increment: 1 } }
              : {}),
          },
        });
        if (dsl !== undefined && checksum) {
          await tx.formVersion.upsert({
            where: { formId_version: { formId: id, version: updated.version } },
            create: {
              formId: id,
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

  async saveDraft(actorRef: string | undefined, data: SaveDraftInput) {
    if (!Array.isArray(data?.fields)) {
      throw new ApiError('VALIDATION_ERROR', 'fields 必须是数组', [
        { field: 'fields', reason: '类型应为 array' },
      ]);
    }
    // 草稿自动同步必须显式指定表单，禁止回退到“最近编辑的表单”，避免误改无关对象。
    if (!data.formId) {
      throw new ApiError('VALIDATION_ERROR', '草稿保存必须携带 formId', [
        {
          field: 'formId',
          reason: '未指定 formId，服务端不会猜测目标表单',
          suggestion:
            '请先通过 POST /api/forms 创建表单，或带上编辑器当前表单的 formId 后重试',
        },
      ]);
    }
    const form = await this.prisma.formDefinition.findUnique({
      where: { id: data.formId },
    });
    if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');

    const dsl = { fields: data.fields };
    assertValidFormDsl(dsl);
    const checksum = checksumOf(dsl);

    // RT-02：响应丢失后的同键重试——先查已完成的幂等回执并回放（不因旧 baseRevision / 失效锁误报 409/423）；
    // 首次请求或不同请求体仍走下面的锁、版本强校验与幂等冲突判定。
    const earlyBaseRevision = data.baseRevision ?? data.revision;
    if (earlyBaseRevision !== undefined) {
      const replay = await this.idempotency.findCompleted<{
        id: number;
        formId: number;
        revision: number;
        changed?: boolean;
        checksum?: string;
        message?: string;
      }>(data.clientMutationId, 'forms.draft', {
        formId: form.id,
        fields: data.fields,
        timestamp: data.timestamp,
        baseRevision: earlyBaseRevision,
      });
      if (replay.hit && replay.response) return replay.response;
    }

    // R02：草稿保存必须带身份 + 有效编辑锁 + 基于最新版本号
    const actor = await this.accounts.requireUser(actorRef);
    const lockToken = data.lockToken?.trim();
    if (!lockToken) {
      throw new ApiError('EDIT_LOCK_INVALID', '未持有编辑锁，不能保存草稿', [
        {
          field: 'lockToken',
          reason:
            '草稿保存必须携带当前持有的编辑锁 token（POST /api/forms/:id/lock 获取）',
        },
      ]);
    }
    await this.locks.assertHeld('form', form.id, actor.username, lockToken);
    const baseRevision = data.baseRevision ?? data.revision;
    if (baseRevision === undefined) {
      throw new ApiError('VALIDATION_ERROR', '草稿保存必须携带 baseRevision', [
        {
          field: 'baseRevision',
          reason: '缺少版本号，无法判断是否基于最新版本保存',
        },
      ]);
    }
    if (baseRevision !== form.version) {
      throw new ApiError(
        'REVISION_CONFLICT',
        '版本已过期，请基于最新版本重新保存',
        [
          {
            field: 'baseRevision',
            reason: `提交版本 ${baseRevision}，当前版本 ${form.version}`,
          },
        ],
      );
    }
    const actorName = actor.username;

    // 内容没变就不涨 revision，避免 10 秒自动同步把版本号刷爆。
    const previousFields = (form.dslJson as { fields?: unknown } | null)
      ?.fields;
    const unchanged =
      previousFields !== undefined &&
      checksumOf(previousFields) === checksumOf(data.fields);
    if (unchanged) {
      return {
        id: form.id,
        formId: form.id,
        revision: form.version,
        serverTime: Date.now(),
        checksum,
        changed: false,
        message: '内容未变化，未生成新版本',
      };
    }

    return this.idempotency.run({
      key: data.clientMutationId,
      scope: 'forms.draft',
      body: {
        formId: form.id,
        fields: data.fields,
        timestamp: data.timestamp,
        baseRevision,
      },
      execute: async (tx) => {
        const updated = await tx.formDefinition.update({
          where: { id: form.id },
          data: { dslJson: dsl as never, version: { increment: 1 } },
        });
        await tx.formVersion.upsert({
          where: {
            formId_version: { formId: form.id, version: updated.version },
          },
          create: {
            formId: form.id,
            version: updated.version,
            dslJson: dsl as never,
            checksum,
            createdBy: actorName ?? null,
          },
          update: {},
        });
        return {
          id: updated.id,
          formId: updated.id,
          revision: updated.version,
          serverTime: Date.now(),
          checksum,
          changed: true,
        };
      },
    });
  }

  async remove(actorRef: string | undefined, id: number) {
    const actor = await this.accounts.requireUser(actorRef);
    const form = await this.prisma.formDefinition.findUnique({ where: { id } });
    if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
    this.assertCanEdit(actor, form.createdBy);
    const published = await this.prisma.publishedVersion.count({
      where: { formId: id },
    });
    if (published > 0) {
      throw new ApiError('VERSION_CONFLICT', '该表单已有发布版本，不能删除', [
        { field: 'id', reason: `存在 ${published} 个发布版本引用` },
      ]);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.formVersion.deleteMany({ where: { formId: id } });
      await tx.formDefinition.delete({ where: { id } });
    });
    return { message: '删除成功' };
  }

  // ---------- 编辑锁兼容接口（表单设计器前端已在用 /api/forms/:id/lock） ----------
  async lockForm(actorRef: string | undefined, id: number, sessionId?: string) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.acquire('form', id, actor.username, sessionId);
  }

  async renewLock(
    actorRef: string | undefined,
    id: number,
    token: string,
    sessionId?: string,
  ) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.renew('form', id, actor.username, token, sessionId);
  }

  async unlock(actorRef: string | undefined, id: number, token?: string) {
    const actor = await this.accounts.requireUser(actorRef);
    return this.locks.release('form', id, actor.username, token);
  }

  private assertCanEdit(
    actor: { username: string; role: string },
    createdBy: string | null,
  ) {
    if (actor.role === 'admin') return;
    if (!createdBy || createdBy === actor.username) return;
    throw new ApiError('FORBIDDEN', '只有创建者或管理员可以修改该表单');
  }
}
