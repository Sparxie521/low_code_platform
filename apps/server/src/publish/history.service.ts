import { Injectable } from '@nestjs/common';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';

const HISTORY_MONTHS = 6; // 需求：审批历史默认在线保留六个自然月（R10）

/** 六个自然月前的同一时刻；若目标月没有同一天（如 8-31），收回到当月最后一天 */
function sixMonthsAgo(now: Date): Date {
  const cutoff = new Date(now.getTime());
  const day = cutoff.getDate();
  cutoff.setDate(1);
  cutoff.setMonth(cutoff.getMonth() - HISTORY_MONTHS);
  const lastDay = new Date(
    cutoff.getFullYear(),
    cutoff.getMonth() + 1,
    0,
  ).getDate();
  cutoff.setDate(Math.min(day, lastDay));
  return cutoff;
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
    const cutoff = sixMonthsAgo(now);

    if (scope === 'expired') {
      const overdue = await this.prisma.flowInstance.findMany({
        where: { createdAt: { lt: cutoff }, archivedAt: null },
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await this.prisma.flowInstance.count({
        where: { createdAt: { lt: cutoff }, archivedAt: null },
      });
      return {
        scope,
        cutoff: cutoff.toISOString(),
        now: now.toISOString(),
        total,
        page,
        pageSize,
        items: overdue,
      };
    }

    const where = scope === 'all' ? {} : { createdAt: { gte: cutoff } };
    const [items, total] = await Promise.all([
      this.prisma.flowInstance.findMany({
        where,
        orderBy: { createdAt: 'desc' },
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
    const cutoff = sixMonthsAgo(new Date());
    const where = {
      createdAt: { lt: cutoff },
      status: { not: 'RUNNING' },
      archivedAt: null,
    };
    const candidates = await this.prisma.flowInstance.findMany({
      where,
      select: { id: true },
    });
    const updated = await this.prisma.flowInstance.updateMany({
      where,
      data: { archivedAt: new Date() },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.username,
        action: 'HISTORY_ARCHIVE',
        objectType: 'flowInstance',
        objectId: 'batch',
        detail: {
          cutoff: cutoff.toISOString(),
          count: updated.count,
          ids: candidates.map((c) => c.id),
        },
      },
    });
    return {
      message: '到期历史已归档（仅标记，不删除，运行中实例已跳过）',
      cutoff: cutoff.toISOString(),
      archived: updated.count,
    };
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
      expired: instance.createdAt < sixMonthsAgo(new Date()),
    };
  }
}
