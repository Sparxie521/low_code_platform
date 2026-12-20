import { AccountsService } from '../accounts/accounts.service';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';
import { FormsService } from './forms.service';

describe('FormsService', () => {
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
  let idempotency: {
    run: ReturnType<typeof vi.fn>;
    findCompleted: ReturnType<typeof vi.fn>;
  };
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let service: FormsService;

  const validDsl = {
    fields: [{ name: 'days', label: '天数', type: 'number', required: true }],
  };

  const formRow = (overrides: Record<string, unknown> = {}) => ({
    id: 5,
    name: '请假申请',
    dslJson: validDsl,
    version: 1,
    status: 'draft',
    createdBy: 'u-1001',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      formDefinition: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
      formVersion: { create: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    };
    prisma = {
      formDefinition: {
        create: vi.fn(),
        update: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
      formVersion: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      publishedVersion: { count: vi.fn().mockResolvedValue(0) },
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
      findCompleted: vi.fn().mockResolvedValue({ hit: false }),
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
    service = new FormsService(
      prisma as unknown as PrismaService,
      locks as unknown as LocksService,
      idempotency as unknown as IdempotencyService,
      accounts as unknown as AccountsService,
    );
  });

  describe('create', () => {
    it('名称为空返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create(undefined, { name: '  ', dslJson: validDsl }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('缺少 DSL 返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create(undefined, { name: 'x' } as never),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('DSL 非法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create(undefined, { name: 'x', dslJson: { wrong: true } }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('创建成功写入 v1 版本并返回 revision', async () => {
      tx.formDefinition.create.mockResolvedValue({ id: 5, version: 1 });
      tx.formVersion.create.mockResolvedValue({ id: 1 });

      const result = await service.create(undefined, {
        name: ' 请假申请 ',
        dslJson: validDsl,
      });

      expect(result).toMatchObject({ id: 5, revision: 1 });
      expect(result.checksum).toHaveLength(64);
      expect(tx.formDefinition.create.mock.calls[0][0].data.name).toBe(
        '请假申请',
      );
      expect(tx.formVersion.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAll / findOne', () => {
    it('findAll 映射 revision 且按更新时间倒序', async () => {
      prisma.formDefinition.findMany.mockResolvedValue([formRow()]);
      const result = await service.findAll();
      expect(result[0]).toMatchObject({ id: 5, revision: 1, version: 1 });
      expect(prisma.formDefinition.findMany.mock.calls[0][0].orderBy).toEqual({
        updatedAt: 'desc',
      });
    });

    it('findOne 不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      await expect(service.findOne(99)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('findOne 返回最近 20 个版本', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      prisma.formVersion.findMany.mockResolvedValue([
        { version: 1, checksum: 'c', createdAt: new Date() },
      ]);

      const result = await service.findOne(5);
      expect(result.revision).toBe(1);
      expect(result.versions).toHaveLength(1);
      expect(prisma.formVersion.findMany.mock.calls[0][0].take).toBe(20);
    });
  });

  describe('update', () => {
    beforeEach(() => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
    });

    it('表单不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      await expect(
        service.update('u-1001', 99, { name: 'x' }),
      ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    });

    it('非创建者不能修改', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ createdBy: 'u-9999' }),
      );
      await expect(
        service.update('u-1001', 5, { name: 'x' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('管理员可以修改他人表单', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ createdBy: 'u-9999' }),
      );
      tx.formDefinition.update.mockResolvedValue(formRow({ name: '新名' }));
      await expect(
        service.update('admin', 5, {
          name: '新名',
          lockToken: 'tok',
          baseRevision: 1,
        }),
      ).resolves.toMatchObject({ id: 5 });
    });

    it('带 lockToken 时校验编辑锁', async () => {
      tx.formDefinition.update.mockResolvedValue(formRow());
      await service.update('u-1001', 5, { lockToken: 'tok', baseRevision: 1 });
      expect(locks.assertHeld).toHaveBeenCalledWith('form', 5, 'u-1001', 'tok');
    });

    it('缺少 lockToken 返回 EDIT_LOCK_INVALID（R02 保存链路强制锁）', async () => {
      await expect(
        service.update('u-1001', 5, { name: '新名', baseRevision: 1 }),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
      expect(locks.assertHeld).not.toHaveBeenCalled();
    });

    it('缺少 baseRevision 返回 VALIDATION_ERROR', async () => {
      await expect(
        service.update('u-1001', 5, { name: '新名', lockToken: 'tok' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('baseRevision 不一致返回 REVISION_CONFLICT', async () => {
      await expect(
        service.update('u-1001', 5, { lockToken: 'tok', baseRevision: 9 }),
      ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    });

    it('DSL 非法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.update('u-1001', 5, {
          dslJson: { wrong: true },
          lockToken: 'tok',
          baseRevision: 1,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('只改名称不递增版本', async () => {
      tx.formDefinition.update.mockResolvedValue(formRow({ name: '新名' }));
      const result = await service.update('u-1001', 5, {
        name: '新名',
        lockToken: 'tok',
        baseRevision: 1,
      });
      expect(result.checksum).toBeUndefined();
      expect(tx.formVersion.upsert).not.toHaveBeenCalled();
    });

    it('带 DSL 时递增版本并写版本历史', async () => {
      tx.formDefinition.update.mockResolvedValue(formRow({ version: 2 }));
      const result = await service.update('u-1001', 5, {
        dslJson: validDsl,
        lockToken: 'tok',
        baseRevision: 1,
      });
      expect(result.revision).toBe(2);
      expect(result.checksum).toHaveLength(64);
      expect(tx.formVersion.upsert).toHaveBeenCalledTimes(1);
    });

    it('RT-02：同键重试回放已完成回执，不再因旧 baseRevision/锁误报 409', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ version: 2 }),
      );
      idempotency.findCompleted.mockResolvedValue({
        hit: true,
        response: { id: 5, revision: 2, serverTime: 1, checksum: 'abc' },
      });
      const result = await service.update('u-1001', 5, {
        dslJson: validDsl,
        lockToken: 'old-token',
        baseRevision: 1,
        clientMutationId: 'mut-retry-1',
      });
      expect(result).toMatchObject({ id: 5, revision: 2 });
      expect(idempotency.findCompleted).toHaveBeenCalledWith(
        'mut-retry-1',
        'forms.update',
        expect.objectContaining({ id: 5, baseRevision: 1 }),
      );
      expect(locks.assertHeld).not.toHaveBeenCalled();
      expect(idempotency.run).not.toHaveBeenCalled();
    });
  });

  describe('saveDraft', () => {
    const base = () => ({
      fields: validDsl.fields,
      timestamp: Date.now(),
      formId: 5,
    });

    it('fields 非数组返回 VALIDATION_ERROR', async () => {
      await expect(
        service.saveDraft(undefined, {
          fields: {} as never,
          timestamp: 1,
          formId: 5,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('缺少 formId 返回 VALIDATION_ERROR（不猜测目标表单）', async () => {
      await expect(
        service.saveDraft(undefined, { fields: [], timestamp: 1 }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('表单不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      await expect(service.saveDraft(undefined, base())).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('草稿 DSL 非法返回 VALIDATION_ERROR', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      await expect(
        service.saveDraft(undefined, {
          fields: [{ label: '无名字段' }],
          timestamp: 1,
          formId: 5,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('带 lockToken 时校验锁并记录创建人', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ dslJson: { fields: [{ name: 'old', type: 'text' }] } }),
      );
      tx.formDefinition.update.mockResolvedValue({ id: 5, version: 2 });

      const result = await service.saveDraft('u-1001', {
        ...base(),
        lockToken: 'tok',
        baseRevision: 1,
      });

      expect(locks.assertHeld).toHaveBeenCalledWith('form', 5, 'u-1001', 'tok');
      expect(result).toMatchObject({ changed: true, revision: 2 });
      expect(tx.formVersion.upsert.mock.calls[0][0].create.createdBy).toBe(
        'u-1001',
      );
    });

    it('缺少 lockToken 返回 EDIT_LOCK_INVALID（R02 草稿保存强制锁）', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      await expect(
        service.saveDraft('u-1001', { ...base(), baseRevision: 1 }),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
      expect(locks.assertHeld).not.toHaveBeenCalled();
    });

    it('缺少 baseRevision 返回 VALIDATION_ERROR', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      await expect(
        service.saveDraft('u-1001', { ...base(), lockToken: 'tok' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('baseRevision 不一致返回 REVISION_CONFLICT', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      await expect(
        service.saveDraft('u-1001', {
          ...base(),
          lockToken: 'tok',
          baseRevision: 9,
        }),
      ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    });

    it('revision 旧字段名等价于 baseRevision（R02 对齐前端）', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
      await expect(
        service.saveDraft('u-1001', {
          ...base(),
          lockToken: 'tok',
          revision: 9,
        }),
      ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    });

    it('内容未变化时 changed:false 且不涨版本', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());

      const result = await service.saveDraft('u-1001', {
        ...base(),
        lockToken: 'tok',
        baseRevision: 1,
      });

      expect(result).toMatchObject({ changed: false, revision: 1 });
      expect(result.message).toContain('未生成新版本');
      expect(idempotency.run).not.toHaveBeenCalled();
    });

    it('内容变化时 changed:true 并递增版本', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ dslJson: { fields: [{ name: 'old', type: 'text' }] } }),
      );
      tx.formDefinition.update.mockResolvedValue({ id: 5, version: 2 });

      const result = await service.saveDraft('u-1001', {
        ...base(),
        lockToken: 'tok',
        baseRevision: 1,
      });
      expect(result).toMatchObject({ changed: true, revision: 2 });
      expect(tx.formDefinition.update.mock.calls[0][0].data.version).toEqual({
        increment: 1,
      });
    });

    it('RT-02：同键重试回放已完成回执，不重复涨版本、不再校验旧锁', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ version: 2 }),
      );
      idempotency.findCompleted.mockResolvedValue({
        hit: true,
        response: {
          id: 5,
          formId: 5,
          revision: 2,
          changed: true,
          checksum: 'abc',
        },
      });
      const result = await service.saveDraft('u-1001', {
        ...base(),
        lockToken: 'old-token',
        baseRevision: 1,
        clientMutationId: 'mut-retry-2',
      });
      expect(result).toMatchObject({ id: 5, revision: 2, changed: true });
      expect(idempotency.findCompleted).toHaveBeenCalledWith(
        'mut-retry-2',
        'forms.draft',
        expect.objectContaining({ formId: 5, baseRevision: 1 }),
      );
      expect(locks.assertHeld).not.toHaveBeenCalled();
      expect(idempotency.run).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    beforeEach(() => {
      prisma.formDefinition.findUnique.mockResolvedValue(formRow());
    });

    it('表单不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      await expect(service.remove('u-1001', 99)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('非创建者不能删除', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(
        formRow({ createdBy: 'u-9999' }),
      );
      await expect(service.remove('u-1001', 5)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('已有发布版本时禁止删除', async () => {
      prisma.publishedVersion.count.mockResolvedValue(1);
      await expect(service.remove('u-1001', 5)).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
      });
      expect(tx.formDefinition.delete).not.toHaveBeenCalled();
    });

    it('无引用时事务内删除版本与定义', async () => {
      await expect(service.remove('u-1001', 5)).resolves.toEqual({
        message: '删除成功',
      });
      expect(tx.formVersion.deleteMany).toHaveBeenCalledWith({
        where: { formId: 5 },
      });
    });
  });

  describe('编辑锁委托', () => {
    it('lockForm 交给 acquire', async () => {
      locks.acquire.mockResolvedValue({ token: 't' });
      await service.lockForm('u-1001', 5, 'sess');
      expect(locks.acquire).toHaveBeenCalledWith('form', 5, 'u-1001', 'sess');
    });

    it('renewLock 交给 renew', async () => {
      locks.renew.mockResolvedValue({ token: 't' });
      await service.renewLock('u-1001', 5, 'tok', 'sess');
      expect(locks.renew).toHaveBeenCalledWith(
        'form',
        5,
        'u-1001',
        'tok',
        'sess',
      );
    });

    it('unlock 交给 release', async () => {
      locks.release.mockResolvedValue({ message: '解锁成功' });
      await service.unlock('u-1001', 5, 'tok');
      expect(locks.release).toHaveBeenCalledWith('form', 5, 'u-1001', 'tok');
    });
  });
});
