import { AccountsService } from '../accounts/accounts.service';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';
import { FlowsService } from './flows.service';

describe('FlowsService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  let locks: {
    assertHeld: ReturnType<typeof vi.fn>;
    acquire: ReturnType<typeof vi.fn>;
    renew: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
  let idempotency: { run: ReturnType<typeof vi.fn> };
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let service: FlowsService;

  const validFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 't1', type: 'userTask', assignees: ['u-1001'] },
      { id: 'end', type: 'end' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 'end' },
    ],
  };

  const flowRow = (overrides: Record<string, unknown> = {}) => ({
    id: 3,
    name: '流程',
    formRef: 1,
    dslJson: validFlow,
    version: 1,
    status: 'draft',
    createdBy: 'u-1001',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      flowDefinition: {
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      flowVersion: { create: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    };
    prisma = {
      flowDefinition: {
        create: vi.fn(),
        update: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
      },
      flowVersion: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      publishedVersion: { count: vi.fn().mockResolvedValue(0) },
      flowInstance: { count: vi.fn().mockResolvedValue(0) },
      $transaction: vi.fn((cb: (client: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    };
    locks = {
      assertHeld: vi.fn().mockResolvedValue(undefined),
      acquire: vi.fn(),
      renew: vi.fn(),
      release: vi.fn(),
    };
    idempotency = {
      run: vi.fn(
        (options: { execute: (client: unknown) => Promise<unknown> }) =>
          options.execute(tx),
      ),
    };
    accounts = {
      requireUser: vi.fn((ref?: string) =>
        Promise.resolve({
          id: ref === 'admin' ? 1 : 2,
          username: ref ?? 'u-1001',
          role: ref === 'admin' ? 'admin' : 'approver',
        }),
      ),
    };
    service = new FlowsService(
      prisma as unknown as PrismaService,
      locks as unknown as LocksService,
      idempotency as unknown as IdempotencyService,
      accounts as unknown as AccountsService,
    );
  });

  describe('create', () => {
    it('缺少 DSL 返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create(undefined, { name: '空' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('悬空连线被拒绝，不落库', async () => {
      await expect(
        service.create(undefined, {
          name: '流程',
          formRef: 1,
          dslJson: { nodes: [], edges: [{ from: 'start', to: 'ghost' }] },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_DSL' });
      expect(tx.flowDefinition.create).not.toHaveBeenCalled();
    });

    it('合法流程写入首个版本', async () => {
      tx.flowDefinition.create.mockResolvedValue({ id: 3, version: 1 });
      tx.flowVersion.create.mockResolvedValue({ id: 1 });

      const result = await service.create(undefined, {
        name: '流程',
        formRef: 1,
        dslJson: validFlow,
      });

      expect(result).toMatchObject({ id: 3, revision: 1 });
      expect(result.checksum).toHaveLength(64);
      expect(tx.flowVersion.create).toHaveBeenCalledTimes(1);
    });

    it('支持直接提交整份 FlowDSL（nodes/edges）', async () => {
      tx.flowDefinition.create.mockResolvedValue({ id: 4, version: 1 });
      tx.flowVersion.create.mockResolvedValue({ id: 1 });

      const result = await service.create(undefined, {
        id: 'flow_leave',
        name: '请假流程',
        nodes: validFlow.nodes,
        edges: validFlow.edges,
      });

      expect(result).toMatchObject({ id: 4 });
      expect(tx.flowDefinition.create.mock.calls[0][0].data.name).toBe(
        '请假流程',
      );
    });

    it('未提供名称时回退到 id，再回退到未命名流程', async () => {
      tx.flowDefinition.create.mockResolvedValue({ id: 5, version: 1 });
      tx.flowVersion.create.mockResolvedValue({ id: 1 });

      await service.create(undefined, {
        id: 'flow_x',
        nodes: validFlow.nodes,
        edges: validFlow.edges,
      });
      expect(tx.flowDefinition.create.mock.calls[0][0].data.name).toBe(
        'flow_x',
      );

      await service.create(undefined, {
        nodes: validFlow.nodes,
        edges: validFlow.edges,
      });
      expect(tx.flowDefinition.create.mock.calls[1][0].data.name).toBe(
        '未命名流程',
      );
      expect(tx.flowDefinition.create.mock.calls[1][0].data.formRef).toBe(0);
    });
  });

  describe('findAll / findOne', () => {
    it('findAll 按更新时间倒序', async () => {
      prisma.flowDefinition.findMany.mockResolvedValue([flowRow()]);
      await service.findAll();
      expect(prisma.flowDefinition.findMany.mock.calls[0][0].orderBy).toEqual({
        updatedAt: 'desc',
      });
    });

    it('findOne 不存在返回 FLOW_NOT_FOUND', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(service.findOne(99)).rejects.toMatchObject({
        code: 'FLOW_NOT_FOUND',
      });
    });

    it('findOne 返回 revision 与最近 20 个版本', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(flowRow());
      prisma.flowVersion.findMany.mockResolvedValue([
        { version: 1, checksum: 'c1', createdAt: new Date() },
      ]);

      const result = await service.findOne(3);
      expect(result.revision).toBe(1);
      expect(result.versions).toHaveLength(1);
      expect(prisma.flowVersion.findMany.mock.calls[0][0].take).toBe(20);
    });
  });

  describe('update', () => {
    beforeEach(() => {
      prisma.flowDefinition.findUnique.mockResolvedValue(flowRow());
    });

    it('流程不存在返回 FLOW_NOT_FOUND', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(
        service.update('u-1001', 99, { name: 'x' }),
      ).rejects.toMatchObject({ code: 'FLOW_NOT_FOUND' });
    });

    it('非创建者且非管理员不能修改', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(
        flowRow({ createdBy: 'u-9999' }),
      );
      await expect(
        service.update('u-1001', 3, { name: 'x' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('管理员可以修改他人流程', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(
        flowRow({ createdBy: 'u-9999' }),
      );
      tx.flowDefinition.update.mockResolvedValue(flowRow({ name: '新名' }));

      await expect(
        service.update('admin', 3, { name: '新名' }),
      ).resolves.toMatchObject({ id: 3 });
    });

    it('带 lockToken 时校验编辑锁', async () => {
      tx.flowDefinition.update.mockResolvedValue(flowRow());
      await service.update('u-1001', 3, { lockToken: 'tok' });
      expect(locks.assertHeld).toHaveBeenCalledWith('flow', 3, 'u-1001', 'tok');
    });

    it('baseRevision 与当前版本不一致返回 REVISION_CONFLICT', async () => {
      await expect(
        service.update('u-1001', 3, { baseRevision: 9 }),
      ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    });

    it('提交的 DSL 非法返回 INVALID_DSL', async () => {
      await expect(
        service.update('u-1001', 3, {
          dslJson: { nodes: [], edges: [{ from: 'start', to: 'ghost' }] },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_DSL' });
    });

    it('只改名称时不递增版本', async () => {
      tx.flowDefinition.update.mockResolvedValue(flowRow({ name: '新名' }));
      const result = await service.update('u-1001', 3, { name: '新名' });

      expect(result.checksum).toBeUndefined();
      expect(tx.flowVersion.upsert).not.toHaveBeenCalled();
      expect(tx.flowDefinition.update.mock.calls[0][0].data).toEqual({
        name: '新名',
      });
    });

    it('带 DSL 时递增版本并写入版本历史', async () => {
      tx.flowDefinition.update.mockResolvedValue(flowRow({ version: 2 }));
      const result = await service.update('u-1001', 3, { dslJson: validFlow });

      expect(result.revision).toBe(2);
      expect(result.checksum).toHaveLength(64);
      expect(tx.flowVersion.upsert).toHaveBeenCalledTimes(1);
      expect(tx.flowDefinition.update.mock.calls[0][0].data.version).toEqual({
        increment: 1,
      });
    });
  });

  describe('remove', () => {
    beforeEach(() => {
      prisma.flowDefinition.findUnique.mockResolvedValue(flowRow());
    });

    it('流程不存在返回 FLOW_NOT_FOUND', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(service.remove('u-1001', 99)).rejects.toMatchObject({
        code: 'FLOW_NOT_FOUND',
      });
    });

    it('非创建者不能删除', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(
        flowRow({ createdBy: 'u-9999' }),
      );
      await expect(service.remove('u-1001', 3)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('已有发布版本时禁止删除', async () => {
      prisma.publishedVersion.count.mockResolvedValue(2);
      await expect(service.remove('u-1001', 3)).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
      });
    });

    it('已有运行实例时禁止删除', async () => {
      prisma.flowInstance.count.mockResolvedValue(1);
      await expect(service.remove('u-1001', 3)).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
      });
    });

    it('无引用时事务内删除版本与定义', async () => {
      await expect(service.remove('u-1001', 3)).resolves.toEqual({
        message: '删除成功',
      });
      expect(tx.flowVersion.deleteMany).toHaveBeenCalledWith({
        where: { flowId: 3 },
      });
      expect(tx.flowDefinition.delete).toHaveBeenCalledWith({
        where: { id: 3 },
      });
    });
  });

  describe('编辑锁委托', () => {
    it('lockFlow 交给 LocksService.acquire', async () => {
      locks.acquire.mockResolvedValue({ token: 't' });
      const result = await service.lockFlow('u-1001', 3, 'sess');
      expect(locks.acquire).toHaveBeenCalledWith('flow', 3, 'u-1001', 'sess');
      expect(result).toEqual({ token: 't' });
    });

    it('renewLock 交给 LocksService.renew', async () => {
      locks.renew.mockResolvedValue({ token: 't' });
      await service.renewLock('u-1001', 3, 'tok', 'sess');
      expect(locks.renew).toHaveBeenCalledWith(
        'flow',
        3,
        'u-1001',
        'tok',
        'sess',
      );
    });

    it('unlock 交给 LocksService.release', async () => {
      locks.release.mockResolvedValue({ message: '解锁成功' });
      await service.unlock('u-1001', 3, 'tok');
      expect(locks.release).toHaveBeenCalledWith('flow', 3, 'u-1001', 'tok');
    });
  });
});
