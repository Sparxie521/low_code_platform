import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';
import { TransfersService } from './transfers.service';

describe('TransfersService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let service: TransfersService;

  const task = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    instanceId: 100,
    nodeId: 't1',
    assignee: 'u-1001',
    status: 'PENDING',
    batch: 1,
    ...overrides,
  });

  const transfer = (overrides: Record<string, unknown> = {}) => ({
    id: 9,
    taskId: 1,
    fromUser: 'u-1001',
    toUser: 'u-1002',
    status: 'PENDING',
    reason: '请假',
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    respondedAt: null,
    createdAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      transferRequest: {
        create: vi.fn(),
        update: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(transfer()),
      },
      task: {
        update: vi.fn(),
        updateMany: vi.fn(),
      },
    };
    prisma = {
      task: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
      },
      transferRequest: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
      flowInstance: { findMany: vi.fn().mockResolvedValue([]) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    };
    accounts = { requireUser: vi.fn() };
    service = new TransfersService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  describe('生命周期', () => {
    it('onModuleInit 启动兜底扫描，onModuleDestroy 清理定时器', () => {
      const clearSpy = vi.spyOn(globalThis, 'clearInterval');
      service.onModuleInit();
      const timer = (service as unknown as { sweepTimer?: unknown }).sweepTimer;
      expect(timer).toBeDefined();

      service.onModuleDestroy();
      expect(clearSpy).toHaveBeenCalledWith(timer);
      clearSpy.mockRestore();
    });
  });

  describe('create', () => {
    beforeEach(() => {
      accounts.requireUser.mockImplementation((ref: string) =>
        Promise.resolve({
          id: 2,
          username: ref,
          role: 'approver',
          departmentId: 1,
        }),
      );
    });

    it('任务不存在返回 TASK_NOT_FOUND', async () => {
      prisma.task.findUnique.mockResolvedValue(null);
      await expect(service.create(1, 'u-1002', 'u-1001')).rejects.toMatchObject(
        { code: 'TASK_NOT_FOUND' },
      );
    });

    it('任务已在转交中返回 TASK_STATE_CONFLICT', async () => {
      prisma.task.findUnique.mockResolvedValue(
        task({ status: 'PENDING_TRANSFER' }),
      );
      await expect(service.create(1, 'u-1002', 'u-1001')).rejects.toMatchObject(
        { code: 'TASK_STATE_CONFLICT' },
      );
    });

    it('任务已处理返回 TASK_ALREADY_COMPLETED', async () => {
      prisma.task.findUnique.mockResolvedValue(task({ status: 'APPROVED' }));
      await expect(service.create(1, 'u-1002', 'u-1001')).rejects.toMatchObject(
        { code: 'TASK_ALREADY_COMPLETED' },
      );
    });

    it('非归属人不能转交', async () => {
      prisma.task.findUnique.mockResolvedValue(task());
      await expect(service.create(1, 'u-1002', 'u-9999')).rejects.toMatchObject(
        { code: 'TASK_NOT_ASSIGNEE' },
      );
    });

    it('不能转交给自己', async () => {
      prisma.task.findUnique.mockResolvedValue(task());
      await expect(service.create(1, 'u-1001', 'u-1001')).rejects.toMatchObject(
        { code: 'VALIDATION_ERROR' },
      );
    });

    it('目标既不同部门也无允许角色时 FORBIDDEN', async () => {
      prisma.task.findUnique.mockResolvedValue(task());
      accounts.requireUser.mockImplementation((ref: string) =>
        Promise.resolve(
          ref === 'u-5001'
            ? { username: 'u-5001', role: 'user', departmentId: 2 }
            : { username: 'u-1001', role: 'approver', departmentId: 1 },
        ),
      );

      await expect(service.create(1, 'u-5001', 'u-1001')).rejects.toMatchObject(
        { code: 'FORBIDDEN' },
      );
    });

    it('已有待接受的转交申请时返回 TASK_STATE_CONFLICT', async () => {
      prisma.task.findUnique.mockResolvedValue(task());
      prisma.transferRequest.findFirst.mockResolvedValue({ id: 1 });
      await expect(service.create(1, 'u-1002', 'u-1001')).rejects.toMatchObject(
        { code: 'TASK_STATE_CONFLICT' },
      );
    });

    it('转交成功：事务内创建申请并把任务置为 PENDING_TRANSFER', async () => {
      prisma.task.findUnique.mockResolvedValue(task());
      prisma.transferRequest.findFirst.mockResolvedValue(null);
      tx.transferRequest.create.mockResolvedValue(transfer());

      const result = await service.create(1, 'u-1002', 'u-1001', '请假');

      expect(result.message).toContain('等待对方接受');
      expect(result.transferId).toBe(9);
      expect(result.toUser).toBe('u-1002');
      expect(tx.task.update.mock.calls[0][0].data.status).toBe(
        'PENDING_TRANSFER',
      );
      expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe(
        'TRANSFER_CREATE',
      );
    });
  });

  describe('inbox', () => {
    it('返回待接受转交并关联任务与实例', async () => {
      accounts.requireUser.mockResolvedValue({ username: 'u-1002' });
      // 第一次是 expireOverdue 的超时扫描，第二次才是待办列表
      prisma.transferRequest.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([transfer()]);
      prisma.task.findMany.mockResolvedValue([task()]);
      prisma.flowInstance.findMany.mockResolvedValue([{ id: 100 }]);

      const result = await service.inbox('u-1002');
      expect(result).toHaveLength(1);
      expect(result[0].task.id).toBe(1);
      expect(result[0].instance.id).toBe(100);
    });

    it('任务或实例缺失时对应字段为 null', async () => {
      accounts.requireUser.mockResolvedValue({ username: 'u-1002' });
      prisma.transferRequest.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([transfer()]);
      prisma.task.findMany.mockResolvedValue([]);
      prisma.flowInstance.findMany.mockResolvedValue([]);

      const result = await service.inbox('u-1002');
      expect(result[0].task).toBeNull();
      expect(result[0].instance).toBeNull();
    });
  });

  describe('accept', () => {
    beforeEach(() => {
      accounts.requireUser.mockResolvedValue({ username: 'u-1002' });
    });

    it('转交记录不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(null);
      await expect(service.accept('u-1002', 9)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('非被转交人不能接受', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(
        transfer({ toUser: 'u-1003' }),
      );
      await expect(service.accept('u-1002', 9)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('已处理的转交不能重复接受（H08）', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(
        transfer({ status: 'REJECTED' }),
      );
      await expect(service.accept('u-1002', 9)).rejects.toMatchObject({
        code: 'TRANSFER_STATE_CONFLICT',
      });
    });

    it('已超时的转交返回 TRANSFER_EXPIRED 并退回任务（H09）', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(
        transfer({ expiresAt: new Date(Date.now() - 1000) }),
      );

      await expect(service.accept('u-1002', 9)).rejects.toMatchObject({
        code: 'TRANSFER_EXPIRED',
      });
      // expireOne 会把申请置为 EXPIRED 并把任务退回原审批人
      expect(tx.transferRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'EXPIRED' }),
        }),
      );
      expect(tx.task.updateMany).toHaveBeenCalled();
    });

    it('原任务状态已变化时返回 TRANSFER_STATE_CONFLICT', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(transfer());
      prisma.task.findUnique.mockResolvedValue(task({ status: 'APPROVED' }));
      await expect(service.accept('u-1002', 9)).rejects.toMatchObject({
        code: 'TRANSFER_STATE_CONFLICT',
      });
    });

    it('接受成功：任务归属转移并写审计', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(transfer());
      prisma.task.findUnique.mockResolvedValue(
        task({ status: 'PENDING_TRANSFER' }),
      );
      tx.task.update.mockResolvedValue(
        task({ assignee: 'u-1002', status: 'PENDING' }),
      );

      const result = await service.accept('u-1002', 9);

      expect(result.message).toContain('归属已转移');
      expect(tx.transferRequest.update.mock.calls[0][0].data.status).toBe(
        'ACCEPTED',
      );
      const taskUpdate = tx.task.update.mock.calls[0][0].data;
      expect(taskUpdate.assignee).toBe('u-1002');
      expect(taskUpdate.originAssignee).toBe('u-1001');
      expect(taskUpdate.status).toBe('PENDING');
      expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe(
        'TRANSFER_ACCEPT',
      );
    });
  });

  describe('reject', () => {
    beforeEach(() => {
      accounts.requireUser.mockResolvedValue({ username: 'u-1002' });
    });

    it('转交记录不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(null);
      await expect(service.reject('u-1002', 9)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('非被转交人不能拒绝', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(
        transfer({ toUser: 'u-1003' }),
      );
      await expect(service.reject('u-1002', 9)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('已处理的转交不能重复拒绝', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(
        transfer({ status: 'ACCEPTED' }),
      );
      await expect(service.reject('u-1002', 9)).rejects.toMatchObject({
        code: 'TRANSFER_STATE_CONFLICT',
      });
    });

    it('拒绝成功：任务退回原审批人并写审计', async () => {
      prisma.transferRequest.findUnique.mockResolvedValue(transfer());
      tx.task.update.mockResolvedValue(task());

      const result = await service.reject('u-1002', 9);

      expect(result.message).toContain('退回原审批人');
      expect(tx.transferRequest.update.mock.calls[0][0].data.status).toBe(
        'REJECTED',
      );
      const taskUpdate = tx.task.update.mock.calls[0][0].data;
      expect(taskUpdate.assignee).toBe('u-1001');
      expect(taskUpdate.status).toBe('PENDING');
      expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe(
        'TRANSFER_REJECT',
      );
    });
  });

  describe('expireOverdue', () => {
    it('无超时转交时返回 0', async () => {
      prisma.transferRequest.findMany.mockResolvedValue([]);
      await expect(service.expireOverdue()).resolves.toEqual({ expired: 0 });
    });

    it('超时转交逐条退回，不产生下游待办', async () => {
      prisma.transferRequest.findMany.mockResolvedValue([
        transfer({ id: 9 }),
        transfer({ id: 10, taskId: 2 }),
      ]);

      const result = await service.expireOverdue();
      expect(result.expired).toBe(2);
      expect(tx.task.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.transferRequest.update).toHaveBeenCalledTimes(2);
    });

    it('并发下已被处理（非 PENDING）时不重复退回', async () => {
      prisma.transferRequest.findMany.mockResolvedValue([transfer({ id: 9 })]);
      tx.transferRequest.findUnique.mockResolvedValue(
        transfer({ id: 9, status: 'ACCEPTED' }),
      );

      const result = await service.expireOverdue();
      expect(result.expired).toBe(1);
      expect(tx.transferRequest.update).not.toHaveBeenCalled();
      expect(tx.task.updateMany).not.toHaveBeenCalled();
    });

    it('申请已被删除时安全跳过', async () => {
      prisma.transferRequest.findMany.mockResolvedValue([transfer({ id: 9 })]);
      tx.transferRequest.findUnique.mockResolvedValue(null);

      const result = await service.expireOverdue();
      expect(result.expired).toBe(1);
      expect(tx.task.updateMany).not.toHaveBeenCalled();
    });
  });
});
