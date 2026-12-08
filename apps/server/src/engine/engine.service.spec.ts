import { AccountsService } from '../accounts/accounts.service';
import { DelegationsService } from '../accounts/delegations.service';
import { TransfersService } from '../accounts/transfers.service';
import { ApiError } from '../common/api-error';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { EngineService } from './engine.service';

describe('EngineService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tx: any = {
    task: { findUnique: vi.fn(), updateMany: vi.fn() },
    flowInstance: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
    flowDefinition: { findUnique: vi.fn() },
  };
  const accounts = {
    requireUser: vi
      .fn()
      .mockResolvedValue({ id: 2, username: 'u-1002', role: 'approver' }),
  };
  const delegations = { findActiveDelegate: vi.fn().mockResolvedValue(null) };
  const transfers = { create: vi.fn() };
  const idempotency = {
    run: vi.fn((options: { execute: (client: unknown) => Promise<unknown> }) =>
      options.execute(tx),
    ),
  };
  let service: EngineService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new EngineService(
      {} as unknown as PrismaService,
      accounts as unknown as AccountsService,
      delegations as unknown as DelegationsService,
      transfers as unknown as TransfersService,
      idempotency as unknown as IdempotencyService,
    );
  });

  it('非任务归属人且无有效代理时拒绝审批', async () => {
    tx.task.findUnique.mockResolvedValue({
      id: 1,
      instanceId: 1,
      assignee: 'u-1001',
      status: 'PENDING',
      nodeId: 't1',
      batch: 1,
    });
    tx.flowInstance.findUnique.mockResolvedValue({ id: 1, status: 'RUNNING' });

    await expect(
      service.approveTask(1, 'APPROVED', { actorId: 'u-1002' }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(tx.task.updateMany).not.toHaveBeenCalled();
  });

  it('转交委托给 TransfersService', async () => {
    transfers.create.mockResolvedValue({ message: 'ok' });
    await service.transferTask(1, 'u-2001', {
      fromUser: 'u-1001',
      reason: '请假',
    });
    expect(transfers.create).toHaveBeenCalledWith(
      1,
      'u-2001',
      'u-1001',
      '请假',
    );
  });
});
