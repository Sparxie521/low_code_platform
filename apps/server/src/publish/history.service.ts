import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';

const HISTORY_MONTHS = 6; // 需求：审批历史默认在线保留六个自然月（R10）

function offsetMonths(now: Date, months: number): Date {
  const cutoff = new Date(now.getTime());
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() + months);
  cutoff.setUTCDate(Math.min(day, lastDayOfMonth(cutoff)));
  return cutoff;
}

function lastDayOfMonth(date: Date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
}

function expiredInstances(
  now: Date,
  cutoff: Date,
): Prisma.FlowInstanceWhereInput {
  const ranges: { lte: Date; gte?: Date }[] = [{ lte: cutoff }];
  // 例如 8 月 29–31 日与 28 日同一时刻到期（目标月只有 28 日）。
  if (now.getUTCDate() === lastDayOfMonth(now)) {
    for (let day = now.getUTCDate() + 1; day <= lastDayOfMonth(cutoff); day++) {
      const end = new Date(cutoff);
      end.setUTCDate(day);
      const beginning = new Date(end);
      beginning.setUTCHours(0, 0, 0, 0);
      ranges.push({ gte: beginning, lte: end });
    }
  }
  return {
    status: { not: 'RUNNING' },
    OR: [
      {
        finishedAt: { not: null },
        OR: ranges.map((range) => ({ finishedAt: range })),
      },
      { finishedAt: null, OR: ranges.map((range) => ({ createdAt: range })) },
    ],
  };
}

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async listInstances(query: {
    scope?: string;
    page?: string;
    pageSize?: string;
  }) {
    const scope = query.scope || 'active';
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
    const now = new Date();
    const cutoff = offsetMonths(now, -HISTORY_MONTHS);
    const expired = expiredInstances(now, cutoff);
    const filters: Record<string, Prisma.FlowInstanceWhereInput> = {
      all: {},
      archived: { archivedAt: { not: null } },
      expired: { archivedAt: null, ...expired },
      active: { archivedAt: null, NOT: expired },
    };
    const where = filters[scope] ?? filters.active;
    const [items, total] = await Promise.all([
      this.prisma.flowInstance.findMany({
        where,
        orderBy: { createdAt: scope === 'expired' ? 'asc' : 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.flowInstance.count({ where }),
    ]);
    return {
      scope,
      cutoff: cutoff.toISOString(),
      now: now.toISOString(),
      total,
      page,
      pageSize,
      items,
    };
  }

  /**
   * 到期归档：只标记，不删除。
   * 运行中的实例无论多旧都不处理，保证旧实例仍可读取启动快照。
   */
  async archiveExpired(actorRef: string | undefined) {
    const actor = await this.accounts.requireAdmin(actorRef);
    const now = new Date();
    const cutoff = offsetMonths(now, -HISTORY_MONTHS);
    const where: Prisma.FlowInstanceWhereInput = {
      ...expiredInstances(now, cutoff),
      archivedAt: null,
    };
    return this.prisma.$transaction(async (tx) => {
      const candidates = await tx.flowInstance.findMany({
        where,
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      const ids: number[] = [];
      for (const { id } of candidates) {
        const result = await tx.flowInstance.updateMany({
          where: { id, ...where },
          data: { archivedAt: now },
        });
        if (result.count === 1) ids.push(id);
      }
      if (ids.length > 0) {
        await tx.auditLog.create({
          data: {
            actorId: actor.username,
            action: 'HISTORY_ARCHIVE',
            objectType: 'flowInstance',
            objectId: 'batch',
            detail: { cutoff: cutoff.toISOString(), count: ids.length, ids },
          },
        });
      }
      return {
        message: '到期历史已归档（仅标记，不删除，运行中实例已跳过）',
        cutoff: cutoff.toISOString(),
        archived: ids.length,
      };
    });
  }

  async detail(instanceId: number) {
    const instance = await this.prisma.flowInstance.findUnique({
      where: { id: instanceId },
    });
    if (!instance) throw new ApiError('INSTANCE_NOT_FOUND');
    const [tasks, version] = await Promise.all([
      this.prisma.task.findMany({
        where: { instanceId },
        orderBy: { id: 'asc' },
      }),
      instance.flowVersionId
        ? this.prisma.publishedVersion.findUnique({
            where: { id: instance.flowVersionId },
          })
        : Promise.resolve(null),
    ]);
    return {
      instance,
      tasks,
      publishedVersion: version,
      retentionMonths: HISTORY_MONTHS,
      expired:
        instance.status !== 'RUNNING' &&
        offsetMonths(
          instance.finishedAt ?? instance.createdAt,
          HISTORY_MONTHS,
        ) <= new Date(),
    };
  }
}
