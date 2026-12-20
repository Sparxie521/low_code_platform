import { AccountsService } from '../accounts/accounts.service';
import { PrismaService } from '../prisma/prisma.service';
import { HistoryService } from './history.service';

describe('HistoryService（R10：六自然月归档 / R25 覆盖）', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  let accounts: { requireAdmin: ReturnType<typeof vi.fn> };
  let service: HistoryService;

  beforeEach(() => {
    prisma = {
      flowInstance: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue(null),
      },
      task: { findMany: vi.fn().mockResolvedValue([]) },
      publishedVersion: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn((run: (tx: unknown) => unknown) => run(prisma)),
    };
    accounts = {
      requireAdmin: vi
        .fn()
        .mockResolvedValue({ username: 'admin', role: 'admin' }),
    };
    service = new HistoryService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('listInstances active：cutoff 为六个自然月前，而非 180 天', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T06:00:00.000Z'));
    const result = await service.listInstances({});
    const args = prisma.flowInstance.findMany.mock.calls[0][0];
    const cutoff = args.where.NOT.OR[0].OR[0].finishedAt.lte as Date;
    expect(cutoff.toISOString()).toBe('2026-06-20T06:00:00.000Z');
    // 180 天会算到 06-23；六自然月是 06-20
    expect(result.cutoff).toBe('2026-06-20T06:00:00.000Z');
    expect(result.scope).toBe('active');
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
  });

  it('R10 边界：2026-06-01 10:00Z 完成的记录在 2026-12-01 09:59:59Z 不应到期', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T09:59:59.000Z'));
    await service.listInstances({ scope: 'expired' });
    const args = prisma.flowInstance.findMany.mock.calls[0][0];
    const cutoff = args.where.OR[0].OR[0].finishedAt.lte as Date;
    expect(cutoff.toISOString()).toBe('2026-06-01T09:59:59.000Z');
    const recordAt = new Date('2026-06-01T10:00:00.000Z');
    expect(recordAt < cutoff).toBe(false); // 尚未满六个月 → 不归档
    expect(args.where.archivedAt).toBeNull();
  });

  it('scope=all 不加时间过滤；expired 只查未归档', async () => {
    await service.listInstances({ scope: 'all' });
    expect(prisma.flowInstance.findMany.mock.calls[0][0].where).toEqual({});
    await service.listInstances({ scope: 'expired' });
    expect(prisma.flowInstance.findMany.mock.calls[1][0].where).toMatchObject({
      archivedAt: null,
    });
  });

  it('分页参数被限制在合法区间', async () => {
    const result = await service.listInstances({ page: '0', pageSize: '999' });
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(100);
    expect(prisma.flowInstance.findMany.mock.calls[0][0]).toMatchObject({
      skip: 0,
      take: 100,
    });
  });

  it('archiveExpired：只标记非 RUNNING 且过期未归档实例，并写审计日志', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T06:00:00.000Z'));
    prisma.flowInstance.findMany.mockResolvedValue([{ id: 3 }, { id: 7 }]);
    prisma.flowInstance.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.archiveExpired('admin');

    expect(accounts.requireAdmin).toHaveBeenCalledWith('admin');
    const where = prisma.flowInstance.updateMany.mock.calls[0][0].where;
    expect((where.OR[0].OR[0].finishedAt.lte as Date).toISOString()).toBe(
      '2026-06-20T06:00:00.000Z',
    );
    expect(where.status).toEqual({ not: 'RUNNING' });
    expect(where.archivedAt).toBeNull();
    expect(result.archived).toBe(2);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: 'admin',
          action: 'HISTORY_ARCHIVE',
        }),
      }),
    );
  });

  it('detail：实例不存在返回 INSTANCE_NOT_FOUND', async () => {
    await expect(service.detail(99)).rejects.toMatchObject({
      code: 'INSTANCE_NOT_FOUND',
    });
  });

  it('detail：按六自然月判断 expired，并返回任务/版本/retentionMonths', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T06:00:00.000Z'));
    prisma.flowInstance.findUnique.mockResolvedValue({
      id: 5,
      createdAt: new Date('2026-06-19T00:00:00.000Z'),
      flowVersionId: 2,
    });
    prisma.task.findMany.mockResolvedValue([{ id: 1 }]);
    prisma.publishedVersion.findUnique.mockResolvedValue({ id: 2, version: 3 });

    const expired = await service.detail(5);
    expect(expired.expired).toBe(true);
    expect(expired.retentionMonths).toBe(6);
    expect(expired.tasks).toHaveLength(1);
    expect(expired.publishedVersion).toMatchObject({ version: 3 });

    prisma.flowInstance.findUnique.mockResolvedValue({
      id: 5,
      createdAt: new Date('2026-06-21T00:00:00.000Z'),
      flowVersionId: null,
    });
    const fresh = await service.detail(5);
    expect(fresh.expired).toBe(false);
    expect(fresh.publishedVersion).toBeNull();
  });
});
