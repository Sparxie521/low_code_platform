import { AccountsService } from '../accounts/accounts.service';
import { DelegationsService } from '../accounts/delegations.service';
import { TransfersService } from '../accounts/transfers.service';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { EngineService } from './engine.service';

describe('EngineService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let delegations: {
    findActiveDelegate: ReturnType<typeof vi.fn>;
    findDelegateRecord: ReturnType<typeof vi.fn>;
  };
  let transfers: { create: ReturnType<typeof vi.fn> };
  let idempotency: { run: ReturnType<typeof vi.fn> };
  let service: EngineService;

  const baseFlow = () => ({
    nodes: [
      { id: 'start', type: 'start' },
      { id: 't1', type: 'userTask', assignees: ['u-1001', 'u-1002'] },
      { id: 'end', type: 'end' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 'end' },
    ],
  });

  const pendingTask = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    instanceId: 100,
    nodeId: 't1',
    assignee: 'u-1001',
    status: 'PENDING',
    batch: 1,
    originAssignee: null,
    createdAt: new Date(),
    ...overrides,
  });

  const runningInstance = (overrides: Record<string, unknown> = {}) => ({
    id: 100,
    flowDefId: 6,
    status: 'RUNNING',
    flowSnapshot: baseFlow(),
    formSnapshot: { days: 5 },
    ccRecords: [],
    nodeBatches: {},
    closedBatches: {},
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      task: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      flowInstance: {
        create: vi.fn(),
        findUnique: vi.fn(),
        update: vi
          .fn()
          .mockResolvedValue({ status: 'COMPLETED', currentNode: 'end' }),
      },
      flowDefinition: { findUnique: vi.fn() },
      formVersion: { findFirst: vi.fn().mockResolvedValue(null) },
      publishedVersion: { findUnique: vi.fn().mockResolvedValue(null) },
      appPointer: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      delegation: { findMany: vi.fn().mockResolvedValue([]) },
      auditLog: { findMany: vi.fn().mockResolvedValue([]) },
      task: { findMany: vi.fn(), findUnique: vi.fn() },
      flowInstance: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      flowDefinition: { findUnique: vi.fn() },
      publishedVersion: { findUnique: vi.fn() },
    };
    accounts = {
      // 未显式传 actorId 时按默认审批人解析；传入时按传入用户解析（模拟真实身份）
      requireUser: vi.fn((ref?: string) =>
        Promise.resolve({
          id: 2,
          username: ref ?? 'u-1001',
          role: 'approver',
        }),
      ),
    };
    delegations = {
      findActiveDelegate: vi.fn().mockResolvedValue(null),
      findDelegateRecord: vi.fn().mockResolvedValue(null),
    };
    transfers = { create: vi.fn() };
    idempotency = {
      run: vi.fn(
        (options: { execute: (client: unknown) => Promise<unknown> }) =>
          options.execute(tx),
      ),
    };
    service = new EngineService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
      delegations as unknown as DelegationsService,
      transfers as unknown as TransfersService,
      idempotency as unknown as IdempotencyService,
    );
  });

  describe('getMyDone', () => {
    it('rejects a missing user without querying all tasks', async () => {
      await expect(service.getMyDone()).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      expect(tx.task.findMany).not.toHaveBeenCalled();
    });

    it('includes legacy self approvals and assigns delegated approvals to the actual actor', async () => {
      prisma.$transaction = (callback: (client: unknown) => unknown) =>
        callback(tx);
      const handledAt = new Date('2026-12-15T09:00:00Z');
      tx.task.findMany.mockResolvedValue([
        pendingTask({
          id: 1,
          status: 'APPROVED',
          createdAt: new Date('2026-12-14T09:00:00Z'),
        }),
        pendingTask({ id: 2, assignee: 'u-1002', status: 'REJECTED' }),
        pendingTask({ id: 3, status: 'APPROVED' }),
      ]);
      tx.auditLog.findMany = vi
        .fn()
        .mockResolvedValueOnce([{ objectId: '2' }])
        .mockResolvedValueOnce([
          { objectId: '2', actorId: 'u-1001', createdAt: handledAt },
          { objectId: '3', actorId: 'u-1002', createdAt: handledAt },
        ]);
      tx.flowInstance.findMany = vi.fn().mockResolvedValue([runningInstance()]);
      const items = await service.getMyDone('u-1001');
      expect(items.map((item) => item.taskId)).toEqual(['2', '1']);
      expect(items[0]).toMatchObject({
        instanceId: '100',
        status: 'REJECTED',
        handledAt: handledAt.toISOString(),
      });
      expect(tx.task.findMany).toHaveBeenCalledWith({
        where: {
          status: { in: ['APPROVED', 'REJECTED', 'ABSTAINED'] },
          OR: [{ assignee: 'u-1001' }, { id: { in: [2] } }],
        },
      });
    });
  });

  it('拒绝更改只读和隐藏字段，审批及审计均不写入', async () => {
    const flow = baseFlow();
    Object.assign(flow.nodes[1], {
      fieldPermissions: [
        { field: 'days', readonly: true },
        { field: 'secret', readonly: false, hidden: true },
      ],
    });
    tx.task.findUnique.mockResolvedValue(pendingTask());
    tx.flowInstance.findUnique.mockResolvedValue(
      runningInstance({ flowSnapshot: flow }),
    );
    for (const formData of [{ days: 7 }, { secret: 'new' }]) {
      await expect(
        service.approveTask(1, 'APPROVED', { formData }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(tx.task.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  describe('startProcess', () => {
    it('流程定义不存在时返回 FLOW_NOT_FOUND', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(service.startProcess(6, {})).rejects.toMatchObject({
        code: 'FLOW_NOT_FOUND',
      });
    });

    it('无发布版本时用流程定义 DSL 创建实例并流转到首个审批节点', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: baseFlow(),
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      const result = await service.startProcess(6, { days: 5 });

      expect(result).toEqual({ id: 100 });
      expect(tx.flowInstance.create).toHaveBeenCalledTimes(1);
      const created = tx.flowInstance.create.mock.calls[0][0].data;
      expect(created.currentNode).toBe('t1');
      expect(tx.flowInstance.findUnique).not.toHaveBeenCalled();
      expect(created.status).toBe('RUNNING');
      expect(created.startedBy).toBe('u-1001');
      // 会签两人 → 两条任务
      expect(tx.task.createMany.mock.calls[0][0].data).toHaveLength(2);
      expect(tx.task.createMany.mock.calls[0][0].data[0].assignee).toBe(
        'u-1001',
      );
    });

    it('有发布指针时使用发布快照并固定版本号', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 9,
        dslJson: baseFlow(),
      });
      tx.appPointer.findUnique.mockResolvedValue({ publishedVersionId: 3 });
      tx.publishedVersion.findUnique.mockResolvedValue({
        id: 3,
        version: 4,
        formId: 5,
        formVersion: 2,
        flowVersion: 4,
        flowSnapshot: baseFlow(),
        formSnapshot: { fields: [] },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 5 });

      const created = tx.flowInstance.create.mock.calls[0][0].data;
      expect(created.flowVersion).toBe(4);
      expect(created.flowVersionId).toBe(3);
      expect(tx.formVersion.findFirst).toHaveBeenCalledTimes(1);
    });

    it('发布快照含必填字段而表单为空时返回 VALIDATION_ERROR', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: baseFlow(),
      });
      tx.appPointer.findUnique.mockResolvedValue({ publishedVersionId: 3 });
      tx.publishedVersion.findUnique.mockResolvedValue({
        id: 3,
        version: 1,
        formId: 5,
        formVersion: 1,
        flowVersion: 1,
        flowSnapshot: baseFlow(),
        formSnapshot: {
          fields: [
            { name: 'days', label: '天数', type: 'number', required: true },
          ],
        },
      });

      await expect(service.startProcess(6, {})).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      expect(tx.flowInstance.create).not.toHaveBeenCalled();
    });

    it('发布快照的必填字段齐全时创建成功', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: baseFlow(),
      });
      tx.appPointer.findUnique.mockResolvedValue({ publishedVersionId: 3 });
      tx.publishedVersion.findUnique.mockResolvedValue({
        id: 3,
        version: 1,
        formId: 5,
        formVersion: 1,
        flowVersion: 1,
        flowSnapshot: baseFlow(),
        formSnapshot: {
          fields: [
            { name: 'days', label: '天数', type: 'number', required: true },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await expect(service.startProcess(6, { days: 3 })).resolves.toEqual({
        id: 100,
      });
    });

    it('流程 DSL 结构非法时返回 VALIDATION_ERROR', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'end', type: 'end' },
          ],
          edges: [{ from: 'start', to: 'ghost' }],
        },
      });

      await expect(service.startProcess(6, {})).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('条件出口命中时走条件分支', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 't2', type: 'userTask', assignees: ['u-2001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1', condition: 'days > 3' },
            { from: 'start', to: 't2', default: true },
            { from: 't1', to: 'end' },
            { from: 't2', to: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 5 });
      expect(tx.task.createMany.mock.calls[0][0].data[0].assignee).toBe(
        'u-1001',
      );
    });

    it('条件都不命中时走默认出口', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 't2', type: 'userTask', assignees: ['u-2001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1', condition: 'days > 3' },
            { from: 'start', to: 't2', default: true },
            { from: 't1', to: 'end' },
            { from: 't2', to: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 1 });
      expect(tx.task.createMany.mock.calls[0][0].data[0].assignee).toBe(
        'u-2001',
      );
    });

    it('条件表达式求值异常时降级为默认出口', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 't2', type: 'userTask', assignees: ['u-2001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1', condition: '(((' },
            { from: 'start', to: 't2', default: true },
            { from: 't1', to: 'end' },
            { from: 't2', to: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 1 });
      expect(tx.task.createMany.mock.calls[0][0].data[0].assignee).toBe(
        'u-2001',
      );
    });

    it('排他网关自动透传（递归跳过）', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'g1', type: 'exclusiveGateway' },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 'g1' },
            { from: 'g1', to: 't1', default: true },
            { from: 't1', to: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 1 });
      const lastUpdate =
        tx.flowInstance.update.mock.calls[
          tx.flowInstance.update.mock.calls.length - 1
        ][0];
      expect(lastUpdate.data.currentNode).toBe('t1');
      expect(tx.task.createMany).toHaveBeenCalledTimes(1);
    });

    it('抄送节点写入 ccRecords 后继续流转', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'cc1', type: 'cc', name: '知会财务', assignees: ['u-2001'] },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 'cc1' },
            { from: 'cc1', to: 't1' },
            { from: 't1', to: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ ccRecords: [] }),
      );

      await service.startProcess(6, { days: 1 });

      const ccUpdate = tx.flowInstance.update.mock.calls.find(
        (call: [{ data: { ccRecords?: unknown } }]) =>
          Array.isArray(call[0].data.ccRecords),
      );
      expect(ccUpdate).toBeDefined();
      expect(ccUpdate[0].data.ccRecords[0].nodeId).toBe('cc1');
      expect(ccUpdate[0].data.ccRecords[0].recipients).toEqual(['u-2001']);
    });

    it('边使用 source/target 写法同样可以流转', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask', assignee: { value: 'u-3001' } },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { source: 'start', target: 't1' },
            { source: 't1', target: 'end' },
          ],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await service.startProcess(6, { days: 1 });
      expect(tx.task.createMany.mock.calls[0][0].data[0].assignee).toBe(
        'u-3001',
      );
    });

    it('直接连到 end 时实例标记为 COMPLETED', async () => {
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'end', type: 'end' },
          ],
          edges: [{ from: 'start', to: 'end' }],
        },
      });
      tx.flowInstance.create.mockResolvedValue({ id: 100 });

      await service.startProcess(6, {});

      const update = tx.flowInstance.update.mock.calls[0][0];
      expect(update.data.status).toBe('COMPLETED');
      expect(update.data.currentNode).toBe('end');
      expect(tx.task.createMany).not.toHaveBeenCalled();
    });
  });

  describe('getMyTodo', () => {
    it('指定审批人时按 assignee 过滤', async () => {
      await service.getMyTodo('u-1001');
      const ownership = prisma.$queryRaw.mock.calls[0][1];
      expect(ownership.sql).toContain('t.assignee IN');
      expect(ownership.values).toContain('u-1001');
    });

    it('all 表示全部待办', async () => {
      await service.getMyTodo('all');
      expect(prisma.$queryRaw.mock.calls[0][1].values).toEqual([]);
    });
  });

  it('代理待办只包含匹配的流程范围并附带展示字段', async () => {
    prisma.$queryRaw.mockResolvedValue([
      {
        ...pendingTask({ assignee: 'u-1002' }),
        flowJson: JSON.stringify(baseFlow()),
        formJson: JSON.stringify({ days: 5 }),
      },
    ]);
    expect(await service.getMyTodo('u-1001')).toEqual([
      expect.objectContaining({
        taskId: '1',
        title: '申请 #100',
        nodeName: 't1',
        delegated: true,
      }),
    ]);
    expect(prisma.$queryRaw.mock.calls[0][1].sql).toContain(
      "CONCAT('flow:', i.flowDefId)",
    );
  });

  it('仅发起人可撤销，撤销关闭待办和转交并写审计', async () => {
    prisma.$transaction = (callback: (client: unknown) => unknown) =>
      callback(tx);
    tx.transferRequest = { updateMany: vi.fn() };
    tx.flowInstance.findUnique.mockResolvedValue(
      runningInstance({ startedBy: 'u-1001' }),
    );
    await expect(service.withdrawInstance(100, 'u-1002')).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
    expect(tx.task.updateMany).not.toHaveBeenCalled();
    tx.task.findMany.mockResolvedValue([{ id: 1 }]);
    tx.flowInstance.update.mockResolvedValue({ id: 100, status: 'WITHDRAWN' });
    expect(await service.withdrawInstance(100, 'u-1001')).toMatchObject({
      status: 'WITHDRAWN',
    });
    expect(tx.task.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CANCELLED' } }),
    );
    expect(tx.transferRequest.updateMany).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'INSTANCE_WITHDRAWN' }),
    });
    tx.task.findUnique.mockResolvedValue(pendingTask({ status: 'CANCELLED' }));
    tx.flowInstance.findUnique.mockResolvedValue(
      runningInstance({ status: 'WITHDRAWN' }),
    );
    await expect(service.approveTask(1, 'APPROVED')).rejects.toMatchObject({
      code: 'TASK_ALREADY_COMPLETED',
    });
  });

  describe('getInstanceDetail', () => {
    it('实例不存在返回 RESOURCE_NOT_FOUND（H04）', async () => {
      prisma.flowInstance.findUnique.mockResolvedValue(null);
      await expect(service.getInstanceDetail(999)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('返回实例、任务与发布版本信息', async () => {
      prisma.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowVersionId: 3 }),
      );
      prisma.task.findMany.mockResolvedValue([{ id: 1 }]);
      prisma.publishedVersion.findUnique.mockResolvedValue({
        id: 3,
        version: 4,
        formVersion: 2,
        flowVersion: 4,
        checksum: 'c',
        createdAt: new Date(),
      });

      const result = await service.getInstanceDetail(100);
      expect(result.instance.id).toBe(100);
      expect(result.tasks).toHaveLength(1);
      expect(result.publishedVersion?.version).toBe(4);
    });

    it('详情省略当前节点隐藏值，保留只读值与存储快照', async () => {
      const flow = baseFlow();
      Object.assign(flow.nodes[1], {
        fieldPermissions: [
          { field: 'secret', hidden: true },
          { field: 'days', readonly: true },
        ],
      });
      const original = runningInstance({
        currentNode: 't1',
        flowSnapshot: flow,
        formSnapshot: { days: 5, secret: 'stored' },
      });
      prisma.flowInstance.findUnique.mockResolvedValue(original);
      prisma.task.findMany.mockResolvedValue([]);
      const result = await service.getInstanceDetail(100);
      expect(result.instance.formSnapshot).toEqual({ days: 5 });
      expect(result.fieldPermissions).toContainEqual({
        field: 'secret',
        hidden: true,
      });
      expect(original.formSnapshot).toEqual({ days: 5, secret: 'stored' });
    });

    it('无发布来源时 publishedVersion 为 null', async () => {
      prisma.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowVersionId: null }),
      );
      prisma.task.findMany.mockResolvedValue([]);

      const result = await service.getInstanceDetail(100);
      expect(result.publishedVersion).toBeNull();
    });

    it('实例快照为空时回退读取流程定义 DSL', async () => {
      prisma.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowSnapshot: { nodes: [], edges: [] } }),
      );
      prisma.task.findMany.mockResolvedValue([]);
      prisma.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        dslJson: baseFlow(),
      });

      const result = await service.getInstanceDetail(100);
      expect(result.flowSnapshot.nodes).toHaveLength(3);
    });

    it('快照与流程定义都缺失时返回空 DSL', async () => {
      prisma.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowSnapshot: {} }),
      );
      prisma.task.findMany.mockResolvedValue([]);
      prisma.flowDefinition.findUnique.mockResolvedValue(null);

      const result = await service.getInstanceDetail(100);
      expect(result.flowSnapshot).toEqual({ nodes: [], edges: [] });
    });
  });

  describe('transferTask', () => {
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

  describe('approveTask', () => {
    it('任务不存在返回 TASK_NOT_FOUND', async () => {
      tx.task.findUnique.mockResolvedValue(null);
      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'TASK_NOT_FOUND' });
    });

    it('实例不存在返回 INSTANCE_NOT_FOUND', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(null);
      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'INSTANCE_NOT_FOUND' });
    });

    it('实例已结束返回 INSTANCE_NOT_RUNNING', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ status: 'REJECTED' }),
      );
      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'INSTANCE_NOT_RUNNING' });
    });

    it('迟到意见只记 LATE_APPROVAL 审计，不流转', async () => {
      tx.task.findUnique.mockResolvedValue(
        pendingTask({ status: 'CANCELLED' }),
      );
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toEqual({
        message: '本会签批次已结束，意见仅记录为历史日志，不触发二次流转',
      });
      expect(tx.auditLog.create.mock.calls[0][0].data.action).toBe(
        'LATE_APPROVAL',
      );
      expect(tx.task.updateMany).not.toHaveBeenCalled();
    });

    it('转交中的任务不能直接审批（H07）', async () => {
      tx.task.findUnique.mockResolvedValue(
        pendingTask({ status: 'PENDING_TRANSFER' }),
      );
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'TASK_STATE_CONFLICT' });
    });

    it('已处理的任务返回 TASK_ALREADY_COMPLETED（H06）', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask({ status: 'APPROVED' }));
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ status: 'COMPLETED' }),
      );

      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'TASK_ALREADY_COMPLETED' });
    });

    it('非归属人且无代理时返回 TASK_NOT_ASSIGNEE', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask({ assignee: 'u-1001' }));
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());
      delegations.findDelegateRecord.mockResolvedValue(null);

      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1002' }),
      ).rejects.toMatchObject({ code: 'TASK_NOT_ASSIGNEE' });
      expect(tx.task.updateMany).not.toHaveBeenCalled();
    });

    it('代理已过期返回 PROXY_GRANT_EXPIRED（H11）', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());
      delegations.findDelegateRecord.mockResolvedValue({ status: 'EXPIRED' });

      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1002' }),
      ).rejects.toMatchObject({ code: 'PROXY_GRANT_EXPIRED' });
    });

    it('有效代理可代为审批并写 DELEGATED_APPROVAL 审计', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());
      delegations.findActiveDelegate.mockResolvedValue({ status: 'ACTIVE' });
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), assignee: 'u-1002', status: 'APPROVED' },
      ]);

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1002',
      });

      expect(result).toMatchObject({ status: 'COMPLETED' });
      const delegated = tx.auditLog.create.mock.calls.find(
        (call: [{ data: { action: string } }]) =>
          call[0].data.action === 'DELEGATED_APPROVAL',
      );
      expect(delegated).toBeDefined();
      expect(delegated[0].data.detail.principal).toBe('u-1001');
    });

    it('并发竞态下更新不到任务返回 TASK_ALREADY_COMPLETED', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());
      tx.task.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.approveTask(1, 'APPROVED', { actorId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'TASK_ALREADY_COMPLETED' });
    });

    it.each(['initiator', 'previous', 'node'] as const)(
      '按 %s 驳回并开启目标新批次',
      async (target) => {
        const flow = baseFlow();
        flow.nodes.push({
          id: 'earlier',
          type: 'userTask',
          assignees: ['u-1002'],
        });
        Object.assign(flow.nodes[1], {
          reject: { enabled: true, target, nodeId: 'earlier' },
        });
        const task = pendingTask({ id: 8, batch: 2 });
        tx.task.findUnique.mockResolvedValue(task);
        tx.task.findMany.mockResolvedValue([{ ...task, status: 'REJECTED' }]);
        tx.task.findFirst = vi.fn().mockResolvedValue({ nodeId: 'earlier' });
        tx.flowInstance.findUnique.mockResolvedValue(
          runningInstance({
            flowSnapshot: flow,
            startedBy: 'u-3001',
            nodeBatches: { earlier: 3, start: 1, t1: 2 },
          }),
        );
        const result = await service.approveTask(8, 'REJECTED', {
          actorId: 'u-1001',
        });
        const nextNodeId = target === 'initiator' ? 'start' : 'earlier';
        expect(result).toMatchObject({ nextNodeId });
        expect(tx.task.createMany).toHaveBeenCalledWith({
          data: [
            expect.objectContaining({
              nodeId: nextNodeId,
              assignee: target === 'initiator' ? 'u-3001' : 'u-1002',
              batch: target === 'initiator' ? 2 : 4,
            }),
          ],
        });
        expect(tx.flowInstance.update).toHaveBeenCalledWith({
          where: { id: 100 },
          data: expect.objectContaining({
            closedBatches: { t1: [2] },
            currentNode: nextNodeId,
          }),
        });
      },
    );

    it('任一模式有同意票仍须等待未处理成员', async () => {
      const flow = baseFlow();
      Object.assign(flow.nodes[1], {
        countersign: { policy: { mode: 'any' } },
      });
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowSnapshot: flow }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        pendingTask({ id: 2 }),
      ]);
      expect(await service.approveTask(1, 'APPROVED')).toEqual({
        message: '当前人员已提交，等待其他会签人员',
      });
      expect(tx.flowInstance.update).not.toHaveBeenCalled();
    });

    it.each([
      [66.66, 'COMPLETED'],
      [66.67, 'REJECTED'],
    ] as const)('比例 %s 保留固定分母', async (threshold, expected) => {
      const flow = baseFlow();
      Object.assign(flow.nodes[1], {
        countersign: { policy: { mode: 'percentage', threshold } },
      });
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowSnapshot: flow }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        pendingTask({ id: 2, status: 'APPROVED' }),
        pendingTask({ id: 3, status: 'ABSTAINED' }),
      ]);
      await service.approveTask(1, 'APPROVED');
      expect(tx.flowInstance.update).toHaveBeenLastCalledWith({
        where: { id: 100 },
        data: expect.objectContaining({ status: expected }),
      });
    });

    it('驳回时取消同实例其他待办并将实例置为 REJECTED', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());

      const result = await service.approveTask(1, 'REJECTED', {
        actorId: 'u-1001',
      });

      expect(result).toBeDefined();
      const cancelCall = tx.task.updateMany.mock.calls.find(
        (call: [{ data: { status?: string } }]) =>
          call[0].data.status === 'CANCELLED',
      );
      expect(cancelCall).toBeDefined();
      const instanceUpdate =
        tx.flowInstance.update.mock.calls[
          tx.flowInstance.update.mock.calls.length - 1
        ][0];
      expect(instanceUpdate.data.status).toBe('REJECTED');
      expect(instanceUpdate.data.closedBatches.t1).toEqual([1]);
    });

    it('批次已关闭时只记录意见', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ closedBatches: { t1: [1] } }),
      );

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toEqual({
        message: '本批次已结束，意见仅记录为历史日志',
      });
    });

    it('会签未集齐时提示等待其他人', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(runningInstance());
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), assignee: 'u-1002', status: 'PENDING' },
      ]);

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toEqual({ message: '当前人员已提交，等待其他会签人员' });
    });

    it('会签全部通过后流转到下一节点', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({
          nodeBatches: { t1: 1 },
        }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), assignee: 'u-1002', status: 'APPROVED' },
      ]);

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toMatchObject({ status: 'COMPLETED' });
    });

    it('会签比例未达标时实例置为 REJECTED', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({
          flowSnapshot: {
            nodes: [
              { id: 'start', type: 'start' },
              {
                id: 't1',
                type: 'countersign',
                assignees: ['u-1001', 'u-1002', 'u-1003'],
                countersign: { policy: { mode: 'ratio', percent: 80 } },
              },
              { id: 'end', type: 'end' },
            ],
            edges: [
              { from: 'start', to: 't1' },
              { from: 't1', to: 'end' },
            ],
          },
        }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), status: 'REJECTED' },
        { ...pendingTask({ id: 3 }), status: 'APPROVED' },
      ]);

      await service.approveTask(1, 'APPROVED', { actorId: 'u-1001' });

      const instanceUpdate =
        tx.flowInstance.update.mock.calls[
          tx.flowInstance.update.mock.calls.length - 1
        ][0];
      expect(instanceUpdate.data.status).toBe('REJECTED');
    });

    it('any 策略下有一票通过即可流转', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({
          flowSnapshot: {
            nodes: [
              { id: 'start', type: 'start' },
              {
                id: 't1',
                type: 'countersign',
                assignees: ['u-1001', 'u-1002'],
                countersign: { policy: { mode: 'any' } },
              },
              { id: 'end', type: 'end' },
            ],
            edges: [
              { from: 'start', to: 't1' },
              { from: 't1', to: 'end' },
            ],
          },
        }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), status: 'REJECTED' },
      ]);

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toMatchObject({ status: 'COMPLETED' });
    });

    it('实例快照为空时回退流程定义 DSL 再流转', async () => {
      tx.task.findUnique.mockResolvedValue(pendingTask());
      tx.flowInstance.findUnique.mockResolvedValue(
        runningInstance({ flowSnapshot: {} }),
      );
      tx.task.findMany.mockResolvedValue([
        pendingTask({ status: 'APPROVED' }),
        { ...pendingTask({ id: 2 }), assignee: 'u-1002', status: 'APPROVED' },
      ]);
      tx.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        dslJson: baseFlow(),
      });

      const result = await service.approveTask(1, 'APPROVED', {
        actorId: 'u-1001',
      });
      expect(result).toMatchObject({ status: 'COMPLETED' });
    });
  });
});
