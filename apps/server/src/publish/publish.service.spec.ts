import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../common/api-error';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { PublishService } from './publish.service';

describe('PublishService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let idempotency: { run: ReturnType<typeof vi.fn> };
  let service: PublishService;

  const formDsl = {
    fields: [{ name: 'days', label: '天数', type: 'number' }],
  };
  const flowDsl = {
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

  beforeEach(() => {
    tx = {
      formVersion: { upsert: vi.fn().mockResolvedValue({}) },
      flowVersion: { upsert: vi.fn().mockResolvedValue({}) },
      publishedVersion: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: 11,
          version: 1,
          createdAt: new Date('2026-12-15T00:00:00.000Z'),
        }),
      },
      appPointer: { upsert: vi.fn().mockResolvedValue({}) },
      formDefinition: { update: vi.fn().mockResolvedValue({}) },
      flowDefinition: { update: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    prisma = {
      formDefinition: { findUnique: vi.fn() },
      flowDefinition: { findUnique: vi.fn() },
      appPointer: { findUnique: vi.fn() },
      publishedVersion: { findUnique: vi.fn(), findMany: vi.fn() },
    };
    accounts = {
      requireUser: vi
        .fn()
        .mockResolvedValue({ username: 'u-1001', role: 'approver' }),
    };
    idempotency = {
      run: vi.fn(
        (options: { execute: (client: unknown) => Promise<unknown> }) =>
          options.execute(tx),
      ),
    };
    service = new PublishService(
      prisma as unknown as PrismaService,
      idempotency as unknown as IdempotencyService,
      accounts as unknown as AccountsService,
    );
  });

  const mockFormFlow = (overrides: Record<string, unknown> = {}) => {
    prisma.formDefinition.findUnique.mockResolvedValue({
      id: 5,
      version: 2,
      dslJson: formDsl,
      createdBy: 'u-1001',
      ...overrides,
    });
    prisma.flowDefinition.findUnique.mockResolvedValue({
      id: 6,
      version: 3,
      dslJson: flowDsl,
    });
  };

  describe('publish', () => {
    it('缺少 formId / flowId 时返回 VALIDATION_ERROR', async () => {
      await expect(service.publish('u-1001', {})).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      await expect(
        service.publish('u-1001', { formId: 5 }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('表单不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      prisma.flowDefinition.findUnique.mockResolvedValue({ id: 6 });
      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    });

    it('流程不存在返回 FLOW_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 5 });
      prisma.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'FLOW_NOT_FOUND' });
    });

    it('非创建者且非管理员不能发布', async () => {
      mockFormFlow({ createdBy: 'u-9999' });
      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('管理员可以发布他人创建的应用', async () => {
      accounts.requireUser.mockResolvedValue({
        username: 'admin',
        role: 'admin',
      });
      mockFormFlow({ createdBy: 'u-9999' });
      const result = await service.publish('admin', { formId: 5, flowId: 6 });
      expect(result.version).toBe(1);
    });

    it('流程 DSL 不满足发布规则时返回 422 INVALID_DSL', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({
        id: 5,
        version: 1,
        dslJson: formDsl,
        createdBy: 'u-1001',
      });
      prisma.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        // userTask 缺少审批人 → 发布检查不通过
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask' },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1' },
            { from: 't1', to: 'end' },
          ],
        },
      });

      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'INVALID_DSL' });
    });

    it('流程引用不存在的表单字段时被 H01 拦截', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({
        id: 5,
        version: 1,
        dslJson: formDsl,
        createdBy: 'u-1001',
      });
      prisma.flowDefinition.findUnique.mockResolvedValue({
        id: 6,
        version: 1,
        dslJson: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 't1', type: 'userTask', assignees: ['u-1001'] },
            { id: 'end', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1', condition: 'ghost > 1' },
            { from: 't1', to: 'end' },
          ],
        },
      });

      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('成功发布：写入版本、指针、状态与审计', async () => {
      mockFormFlow();
      const result = await service.publish('u-1001', {
        formId: 5,
        flowId: 6,
        note: '首次发布',
      });

      expect(result).toMatchObject({
        id: 11,
        appKey: 'flow:6',
        version: 1,
        formId: 5,
        flowId: 6,
        publishedBy: 'u-1001',
      });
      expect(result.checksum).toHaveLength(64);
      expect(tx.formVersion.upsert).toHaveBeenCalledTimes(1);
      expect(tx.flowVersion.upsert).toHaveBeenCalledTimes(1);
      expect(tx.appPointer.upsert).toHaveBeenCalledTimes(1);
      expect(tx.formDefinition.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: { status: 'published' },
      });
      expect(tx.flowDefinition.update).toHaveBeenCalledWith({
        where: { id: 6 },
        data: { status: 'published' },
      });
      const audit = tx.auditLog.create.mock.calls[0][0].data;
      expect(audit.action).toBe('PUBLISH');
      expect(audit.detail.note).toBe('首次发布');
    });

    it('已有版本时版本号递增', async () => {
      mockFormFlow();
      tx.publishedVersion.findFirst.mockResolvedValue({ version: 4 });
      tx.publishedVersion.create.mockResolvedValue({
        id: 12,
        version: 5,
        createdAt: new Date('2026-12-15T00:00:00.000Z'),
      });

      const result = await service.publish('u-1001', { formId: 5, flowId: 6 });
      expect(result.version).toBe(5);
    });

    it('自定义 appKey 会写入指针与审计', async () => {
      mockFormFlow();
      const result = await service.publish('u-1001', {
        formId: 5,
        flowId: 6,
        appKey: ' leave-app ',
      });
      expect(result.appKey).toBe('leave-app');
      expect(tx.appPointer.upsert.mock.calls[0][0].where.appKey).toBe(
        'leave-app',
      );
    });

    it('版本号并发冲突（P2002）时自动重试并成功', async () => {
      mockFormFlow();
      idempotency.run
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockImplementationOnce(
          (options: { execute: (client: unknown) => Promise<unknown> }) =>
            options.execute(tx),
        );

      const result = await service.publish('u-1001', { formId: 5, flowId: 6 });
      expect(result.version).toBe(1);
      expect(idempotency.run).toHaveBeenCalledTimes(2);
    });

    it('非版本冲突错误直接抛出，不重试', async () => {
      mockFormFlow();
      idempotency.run.mockRejectedValueOnce(new ApiError('INTERNAL_ERROR'));
      await expect(
        service.publish('u-1001', { formId: 5, flowId: 6 }),
      ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
      expect(idempotency.run).toHaveBeenCalledTimes(1);
    });
  });

  describe('current', () => {
    it('缺少 appKey 返回 VALIDATION_ERROR', async () => {
      await expect(service.current('')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('未发布过返回 RESOURCE_NOT_FOUND', async () => {
      prisma.appPointer.findUnique.mockResolvedValue(null);
      await expect(service.current('flow:6')).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('返回当前指针指向的版本', async () => {
      prisma.appPointer.findUnique.mockResolvedValue({
        publishedVersionId: 11,
      });
      prisma.publishedVersion.findUnique.mockResolvedValue({ id: 11 });
      await expect(service.current('flow:6')).resolves.toEqual({ id: 11 });
    });
  });

  describe('versions', () => {
    it('缺少 appKey 返回 VALIDATION_ERROR', async () => {
      await expect(service.versions('')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('按版本号倒序返回历史', async () => {
      prisma.publishedVersion.findMany.mockResolvedValue([{ id: 12 }]);
      const result = await service.versions('flow:6');
      expect(result).toHaveLength(1);
      expect(prisma.publishedVersion.findMany.mock.calls[0][0].orderBy).toEqual(
        { version: 'desc' },
      );
    });
  });

  describe('version', () => {
    it('版本不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.publishedVersion.findUnique.mockResolvedValue(null);
      await expect(service.version(99)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('返回指定版本', async () => {
      prisma.publishedVersion.findUnique.mockResolvedValue({ id: 3 });
      await expect(service.version(3)).resolves.toEqual({ id: 3 });
    });
  });
});
