import { Injectable } from '@nestjs/common';

import { ApiError } from '../common/api-error';
import {
  assertFlowFieldReferences,
  assertPublishableFlowDsl,
  assertValidFormDsl,
  checksumOf,
} from '../common/dsl-validator';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';

export interface PublishInput {
  formId?: number;
  flowId?: number;
  appKey?: string;
  clientMutationId?: string;
  note?: string;
}

@Injectable()
export class PublishService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly accounts: AccountsService,
  ) {}

  async publish(actorRef: string | undefined, input: PublishInput) {
    if (!input.formId || !input.flowId) {
      throw new ApiError(
        'VALIDATION_ERROR',
        '发布必须同时指定 formId 和 flowId',
        [{ field: 'formId', reason: 'formId 与 flowId 均为必填' }],
      );
    }
    const actor = await this.accounts.requireUser(actorRef);
    const [form, flow] = await Promise.all([
      this.prisma.formDefinition.findUnique({ where: { id: input.formId } }),
      this.prisma.flowDefinition.findUnique({ where: { id: input.flowId } }),
    ]);
    if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
    if (!flow) throw new ApiError('FLOW_NOT_FOUND');
    this.assertCanPublish(actor, form.createdBy);

    assertValidFormDsl(form.dslJson);
    assertPublishableFlowDsl(flow.dslJson);
    // 跨 DSL 校验：流程引用的表单字段必须存在（H01）
    assertFlowFieldReferences(form.dslJson, flow.dslJson);

    const appKey = input.appKey?.trim() || `flow:${flow.id}`;
    const formChecksum = checksumOf(form.dslJson);
    const flowChecksum = checksumOf(flow.dslJson);
    const checksum = checksumOf({ form: formChecksum, flow: flowChecksum });

    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.idempotency.run({
          key: input.clientMutationId,
          scope: 'publish',
          body: { formId: form.id, flowId: flow.id, appKey, checksum },
          execute: async (tx) => {
            await tx.formVersion.upsert({
              where: {
                formId_version: { formId: form.id, version: form.version },
              },
              create: {
                formId: form.id,
                version: form.version,
                dslJson: form.dslJson,
                checksum: formChecksum,
                createdBy: actor.username,
              },
              update: {},
            });
            await tx.flowVersion.upsert({
              where: {
                flowId_version: { flowId: flow.id, version: flow.version },
              },
              create: {
                flowId: flow.id,
                version: flow.version,
                dslJson: flow.dslJson,
                checksum: flowChecksum,
                createdBy: actor.username,
              },
              update: {},
            });

            const latest = await tx.publishedVersion.findFirst({
              where: { appKey },
              orderBy: { version: 'desc' },
            });
            const nextVersion = (latest?.version ?? 0) + 1;
            const published = await tx.publishedVersion.create({
              data: {
                appKey,
                version: nextVersion,
                formId: form.id,
                flowId: flow.id,
                formVersion: form.version,
                flowVersion: flow.version,
                formSnapshot: form.dslJson,
                flowSnapshot: flow.dslJson,
                checksum,
                clientMutationId: input.clientMutationId ?? null,
                publishedBy: actor.username,
                status: 'PUBLISHED',
              },
            });
            await tx.appPointer.upsert({
              where: { appKey },
              create: { appKey, publishedVersionId: published.id },
              update: { publishedVersionId: published.id },
            });
            await tx.formDefinition.update({
              where: { id: form.id },
              data: { status: 'published' },
            });
            await tx.flowDefinition.update({
              where: { id: flow.id },
              data: { status: 'published' },
            });
            await tx.auditLog.create({
              data: {
                actorId: actor.username,
                action: 'PUBLISH',
                objectType: 'app',
                objectId: appKey,
                detail: {
                  versionId: published.id,
                  version: published.version,
                  checksum,
                  note: input.note ?? null,
                  formVersion: form.version,
                  flowVersion: flow.version,
                },
              },
            });
            return {
              id: published.id,
              appKey,
              version: published.version,
              checksum,
              formId: form.id,
              flowId: flow.id,
              formVersion: form.version,
              flowVersion: flow.version,
              publishedBy: actor.username,
              publishedAt: published.createdAt.toISOString(),
            };
          },
        });
      } catch (error) {
        lastError = error;
        // 并发发布不同键时可能争用同一个 appKey+version，重试即可拿到下一个序号。
        if (this.isVersionConflict(error) && attempt < 2) {
          await new Promise((resolve) =>
            setTimeout(resolve, 50 * (attempt + 1)),
          );
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  async current(appKey: string) {
    if (!appKey) {
      throw new ApiError('VALIDATION_ERROR', '缺少 appKey', [
        { field: 'appKey', reason: '必填' },
      ]);
    }
    const pointer = await this.prisma.appPointer.findUnique({
      where: { appKey },
    });
    if (!pointer)
      throw new ApiError('RESOURCE_NOT_FOUND', '该应用尚未发布任何版本');
    return this.prisma.publishedVersion.findUnique({
      where: { id: pointer.publishedVersionId },
    });
  }

  async versions(appKey: string) {
    if (!appKey) {
      throw new ApiError('VALIDATION_ERROR', '缺少 appKey', [
        { field: 'appKey', reason: '必填' },
      ]);
    }
    return this.prisma.publishedVersion.findMany({
      where: { appKey },
      orderBy: { version: 'desc' },
    });
  }

  async version(id: number) {
    const found = await this.prisma.publishedVersion.findUnique({
      where: { id },
    });
    if (!found) throw new ApiError('RESOURCE_NOT_FOUND', '发布版本不存在');
    return found;
  }

  private assertCanPublish(
    actor: { username: string; role: string },
    createdBy: string | null,
  ) {
    if (actor.role === 'admin') return;
    if (!createdBy || createdBy === actor.username) return;
    throw new ApiError('FORBIDDEN', '只有创建者或管理员可以发布该应用');
  }

  private isVersionConflict(error: unknown) {
    return (error as { code?: string }).code === 'P2002';
  }
}
