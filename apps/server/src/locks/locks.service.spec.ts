import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { LocksService } from './locks.service';

describe('LocksService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  let service: LocksService;

  const future = () => new Date(Date.now() + 60_000);
  const past = () => new Date(Date.now() - 60_000);

  const lockRow = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    objectType: 'form',
    objectId: 7,
    ownerId: 'u-1001',
    token: 'tok-1',
    sessionId: null as string | null,
    leaseExpireAt: future(),
    acquiredAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      editLock: {
        findUnique: vi.fn(),
        create: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
      },
      formDefinition: { findUnique: vi.fn() },
      flowDefinition: { findUnique: vi.fn() },
      user: { findFirst: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    service = new LocksService(prisma as unknown as PrismaService);
  });

  describe('normalizeType', () => {
    it('接受 form / forms / flow / flows', () => {
      expect(LocksService.normalizeType('form')).toBe('form');
      expect(LocksService.normalizeType('forms')).toBe('form');
      expect(LocksService.normalizeType('flow')).toBe('flow');
      expect(LocksService.normalizeType('flows')).toBe('flow');
    });

    it('其他类型返回 VALIDATION_ERROR', () => {
      expect(() => LocksService.normalizeType('user')).toThrowError(ApiError);
      try {
        LocksService.normalizeType('user');
      } catch (error) {
        expect((error as ApiError).code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('acquire', () => {
    it('对象不存在时返回 RESOURCE_NOT_FOUND', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue(null);
      await expect(service.acquire('form', 7, 'u-1001')).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
      expect(prisma.editLock.create).not.toHaveBeenCalled();
    });

    it('flow 对象不存在时同样返回 RESOURCE_NOT_FOUND', async () => {
      prisma.flowDefinition.findUnique.mockResolvedValue(null);
      await expect(service.acquire('flow', 9, 'u-1001')).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('无锁时创建成功并返回租约信息', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      prisma.editLock.findUnique.mockResolvedValue(null);
      prisma.editLock.create.mockResolvedValue(lockRow({ token: 'new-tok' }));

      const result = await service.acquire('form', 7, 'u-1001', 'sess-1');
      expect(result.token).toBe('new-tok');
      expect(result.leaseMs).toBe(60_000);
      expect(result.message).toBe('锁定成功');
      expect(prisma.editLock.create).toHaveBeenCalledTimes(1);
    });

    it('他人持有且租约未过期时返回 EDIT_LOCK_CONFLICT', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ ownerId: 'u-9999', leaseExpireAt: future() }),
      );

      await expect(service.acquire('form', 7, 'u-1001')).rejects.toMatchObject({
        code: 'EDIT_LOCK_CONFLICT',
      });
    });

    it('创建遇到 P2002 唯一冲突时重试一次', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      // 第 1 次读为空 → 尝试创建；第 2 次读到已存在的锁 → 走续约；第 3 次读回最新锁
      prisma.editLock.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(lockRow({ ownerId: 'u-1001' }))
        .mockResolvedValueOnce(lockRow({ ownerId: 'u-1001' }));
      prisma.editLock.create.mockRejectedValue({ code: 'P2002' });
      prisma.editLock.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.acquire('form', 7, 'u-1001');
      expect(result.objectId).toBe(7);
      expect(prisma.editLock.create).toHaveBeenCalledTimes(1);
    });

    it('同用户重复获取视为续约', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      const row = lockRow({ ownerId: 'u-1001' });
      prisma.editLock.findUnique
        .mockResolvedValueOnce(row)
        .mockResolvedValueOnce(row);
      prisma.editLock.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.acquire('form', 7, 'u-1001');
      expect(result.ownerId).toBe('u-1001');
      expect(prisma.editLock.updateMany).toHaveBeenCalledTimes(1);
      // StrictMode 等重复取锁场景下续约不换 token，避免旧请求覆盖新 token。
      expect(prisma.editLock.updateMany.mock.calls[0][0].data.token).toBe(
        'tok-1',
      );
    });

    it('过期锁允许抢占', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      const row = lockRow({ ownerId: 'u-9999', leaseExpireAt: past() });
      prisma.editLock.findUnique
        .mockResolvedValueOnce(row)
        .mockResolvedValueOnce(lockRow({ ownerId: 'u-1001' }));
      prisma.editLock.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.acquire('form', 7, 'u-1001');
      expect(result.ownerId).toBe('u-1001');
    });

    it('并发抢占失手（count=0）时返回 EDIT_LOCK_CONFLICT', async () => {
      prisma.formDefinition.findUnique.mockResolvedValue({ id: 7 });
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ ownerId: 'u-9999', leaseExpireAt: past() }),
      );
      prisma.editLock.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.acquire('form', 7, 'u-1001')).rejects.toMatchObject({
        code: 'EDIT_LOCK_CONFLICT',
      });
    });
  });

  describe('renew', () => {
    it('锁不存在时返回 EDIT_LOCK_INVALID', async () => {
      prisma.editLock.findUnique.mockResolvedValue(null);
      await expect(
        service.renew('form', 7, 'u-1001', 'tok-1'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('token 不匹配时返回 EDIT_LOCK_INVALID', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow({ token: 'tok-1' }));
      await expect(
        service.renew('form', 7, 'u-1001', 'tok-x'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('会话变化时返回 EDIT_LOCK_INVALID', async () => {
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ sessionId: 'sess-old' }),
      );
      await expect(
        service.renew('form', 7, 'u-1001', 'tok-1', 'sess-new'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('租约已到期（count=0）时返回 EDIT_LOCK_INVALID', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow());
      prisma.editLock.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.renew('form', 7, 'u-1001', 'tok-1'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('续约成功返回新到期时间', async () => {
      const row = lockRow();
      prisma.editLock.findUnique
        .mockResolvedValueOnce(row)
        .mockResolvedValueOnce(row);
      prisma.editLock.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.renew('form', 7, 'u-1001', 'tok-1');
      expect(result.message).toBe('续约成功');
      expect(typeof result.expireAt).toBe('string');
    });
  });

  describe('assertHeld', () => {
    it('无锁时拒绝保存', async () => {
      prisma.editLock.findUnique.mockResolvedValue(null);
      await expect(
        service.assertHeld('form', 7, 'u-1001', 'tok-1'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('token 不匹配时拒绝保存', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow());
      await expect(
        service.assertHeld('form', 7, 'u-1001', 'bad'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('租约过期时拒绝保存', async () => {
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ leaseExpireAt: past() }),
      );
      await expect(
        service.assertHeld('form', 7, 'u-1001', 'tok-1'),
      ).rejects.toMatchObject({ code: 'EDIT_LOCK_INVALID' });
    });

    it('持有且未过期时通过', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow());
      await expect(
        service.assertHeld('form', 7, 'u-1001', 'tok-1'),
      ).resolves.toBeUndefined();
    });
  });

  describe('release', () => {
    it('锁不存在时返回 RESOURCE_NOT_FOUND', async () => {
      prisma.editLock.findUnique.mockResolvedValue(null);
      await expect(service.release('form', 7, 'u-1001')).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('非持有者不能释放', async () => {
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ ownerId: 'u-9999' }),
      );
      await expect(service.release('form', 7, 'u-1001')).rejects.toMatchObject({
        code: 'EDIT_LOCK_CONFLICT',
      });
    });

    it('释放成功并写入 LOCK_RELEASE 审计（含释放时间）', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow());
      prisma.editLock.delete.mockResolvedValue({ id: 1 });
      prisma.auditLog.create.mockResolvedValue({ id: 1 });

      const result = await service.release('form', 7, 'u-1001', 'tok-1');
      expect(result.message).toBe('解锁成功');
      const audit = prisma.auditLog.create.mock.calls[0][0].data;
      expect(audit.action).toBe('LOCK_RELEASE');
      expect(audit.objectId).toBe('7');
      expect(audit.detail.ownerId).toBe('u-1001');
      expect(typeof audit.detail.releasedAt).toBe('string');
    });
  });

  describe('forceUnlock', () => {
    it('非管理员返回 FORBIDDEN', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 2,
        username: 'u-1001',
        role: 'approver',
        status: 'ACTIVE',
      });
      await expect(
        service.forceUnlock('form', 7, 'u-1001', '误锁'),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('已停用管理员同样被拒', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 1,
        username: 'admin',
        role: 'admin',
        status: 'DISABLED',
      });
      await expect(
        service.forceUnlock('form', 7, 'admin', ''),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('管理员强制解锁有锁对象并留痕', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 1,
        username: 'admin',
        role: 'admin',
        status: 'ACTIVE',
      });
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ ownerId: 'u-1001' }),
      );
      prisma.editLock.delete.mockResolvedValue({ id: 1 });
      prisma.auditLog.create.mockResolvedValue({ id: 9 });

      const result = await service.forceUnlock('form', 7, 'admin', '卡住');
      expect(result.message).toContain('已记录审计日志');
      const audit = prisma.auditLog.create.mock.calls[0][0].data;
      expect(audit.action).toBe('FORCE_UNLOCK');
      expect(audit.detail.previousOwner).toBe('u-1001');
      expect(audit.detail.reason).toBe('卡住');
    });

    it('管理员对无锁对象强制解锁也会留痕', async () => {
      prisma.user.findFirst.mockResolvedValue({
        id: 1,
        username: 'admin',
        role: 'admin',
        status: 'ACTIVE',
      });
      prisma.editLock.findUnique.mockResolvedValue(null);
      prisma.auditLog.create.mockResolvedValue({ id: 10 });

      await service.forceUnlock('flow', 3, 'admin', '');
      expect(prisma.editLock.delete).not.toHaveBeenCalled();
      const audit = prisma.auditLog.create.mock.calls[0][0].data;
      expect(audit.detail.previousOwner).toBeNull();
      expect(audit.detail.reason).toBe('未填写原因');
    });
  });

  describe('getStatus', () => {
    it('无锁返回 locked=false', async () => {
      prisma.editLock.findUnique.mockResolvedValue(null);
      const result = await service.getStatus('form', 7);
      expect(result).toEqual({
        locked: false,
        objectType: 'form',
        objectId: 7,
      });
    });

    it('租约过期同样视为未锁定', async () => {
      prisma.editLock.findUnique.mockResolvedValue(
        lockRow({ leaseExpireAt: past() }),
      );
      const result = await service.getStatus('form', 7);
      expect(result.locked).toBe(false);
    });

    it('有有效锁返回持有者与到期时间', async () => {
      prisma.editLock.findUnique.mockResolvedValue(lockRow());
      const result = await service.getStatus('form', 7);
      expect(result.locked).toBe(true);
      expect(result.ownerId).toBe('u-1001');
      expect(typeof result.expireAt).toBe('string');
    });
  });
});
