import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';
import { DelegationsService } from './delegations.service';

describe('DelegationsService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  let accounts: { requireUser: ReturnType<typeof vi.fn> };
  let service: DelegationsService;

  const principal = { id: 2, username: 'u-1001', role: 'approver' };
  const agent = { id: 3, username: 'u-1002', role: 'approver' };
  const admin = { id: 1, username: 'admin', role: 'admin' };

  const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000);
  const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000);

  const delegationRow = (overrides: Record<string, unknown> = {}) => ({
    id: 5,
    principalId: 'u-1001',
    agentId: 'u-1002',
    scope: 'ALL',
    startAt: new Date(),
    endAt: tomorrow(),
    status: 'ACTIVE',
    createdBy: 'u-1001',
    createdAt: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      user: { findUnique: vi.fn() },
      task: { count: vi.fn().mockResolvedValue(0) },
      delegation: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    accounts = {
      requireUser: vi.fn((ref?: string) => {
        if (ref === 'u-1002') return Promise.resolve(agent);
        if (ref === 'admin') return Promise.resolve(admin);
        if (ref === 'u-5001')
          return Promise.resolve({ id: 7, username: 'u-5001', role: 'user' });
        return Promise.resolve(principal);
      }),
    };
    service = new DelegationsService(
      prisma as unknown as PrismaService,
      accounts as unknown as AccountsService,
    );
    prisma.user.findUnique.mockResolvedValue(principal);
  });

  const baseInput = () => ({
    principalId: 'u-1001',
    agentId: 'u-1002',
    endAt: tomorrow().toISOString(),
  });

  describe('create', () => {
    it('代理人不能为空', async () => {
      await expect(
        service.create('u-1001', { principalId: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('非本人且非管理员不能为他人设置代理', async () => {
      accounts.requireUser.mockImplementation((ref?: string) => {
        if (ref === 'u-1002') return Promise.resolve(agent);
        return Promise.resolve(
          ref === 'u-5001'
            ? { id: 7, username: 'u-5001', role: 'user' }
            : principal,
        );
      });

      await expect(
        service.create('u-5001', {
          principalId: 'u-1001',
          agentId: 'u-1002',
          endAt: tomorrow().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('管理员可以为他人设置代理', async () => {
      accounts.requireUser.mockImplementation((ref?: string) => {
        if (ref === 'admin') return Promise.resolve(admin);
        if (ref === 'u-1002') return Promise.resolve(agent);
        return Promise.resolve(principal);
      });
      prisma.delegation.create.mockResolvedValue(delegationRow());

      const result = await service.create('admin', baseInput());
      expect(result.id).toBe(5);
      expect(prisma.delegation.create.mock.calls[0][0].data.createdBy).toBe(
        'admin',
      );
    });

    it('不能把任务代理给自己', async () => {
      await expect(
        service.create('u-1001', {
          principalId: 'u-1001',
          agentId: 'u-1001',
          endAt: tomorrow().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('缺少 endAt 返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create('u-1001', { principalId: 'u-1001', agentId: 'u-1002' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('时间格式非法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create('u-1001', {
          principalId: 'u-1001',
          agentId: 'u-1002',
          endAt: 'not-a-date',
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('结束时间早于开始时间返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create('u-1001', {
          principalId: 'u-1001',
          agentId: 'u-1002',
          startAt: tomorrow().toISOString(),
          endAt: new Date(Date.now() + 1000).toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('结束时间早于当前时间返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create('u-1001', {
          principalId: 'u-1001',
          agentId: 'u-1002',
          startAt: yesterday().toISOString(),
          endAt: yesterday().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('代理范围不合法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.create('u-1001', { ...baseInput(), scope: 'dept:1' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('非责任审批人不能设置代理', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 7,
        username: 'u-5001',
        role: 'user',
      });
      prisma.task.count.mockResolvedValue(0);
      accounts.requireUser.mockImplementation((ref?: string) => {
        if (ref === 'u-5001')
          return Promise.resolve({ id: 7, username: 'u-5001', role: 'user' });
        if (ref === 'u-1002') return Promise.resolve(agent);
        return Promise.resolve({ id: 7, username: 'u-5001', role: 'user' });
      });

      await expect(
        service.create('u-5001', {
          principalId: 'u-5001',
          agentId: 'u-1002',
          endAt: tomorrow().toISOString(),
        }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('普通用户有待办任务时允许设置代理', async () => {
      accounts.requireUser.mockImplementation((ref?: string) => {
        if (ref === 'u-5001')
          return Promise.resolve({ id: 7, username: 'u-5001', role: 'user' });
        if (ref === 'u-1002') return Promise.resolve(agent);
        return Promise.resolve({ id: 7, username: 'u-5001', role: 'user' });
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 7,
        username: 'u-5001',
        role: 'user',
      });
      prisma.task.count.mockResolvedValue(2);
      prisma.delegation.create.mockResolvedValue(delegationRow());

      await expect(
        service.create('u-5001', {
          principalId: 'u-5001',
          agentId: 'u-1002',
          endAt: tomorrow().toISOString(),
        }),
      ).resolves.toMatchObject({ id: 5 });
    });

    it('授权人不存在返回 UNAUTHENTICATED', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.create('u-1001', baseInput())).rejects.toMatchObject(
        { code: 'UNAUTHENTICATED' },
      );
    });

    it('构成代理链时返回 FORBIDDEN', async () => {
      prisma.delegation.findMany.mockResolvedValue([
        { principalId: 'u-9999', agentId: 'u-1001' },
      ]);
      await expect(service.create('u-1001', baseInput())).rejects.toMatchObject(
        { code: 'FORBIDDEN' },
      );
    });

    it('构成循环代理时返回 FORBIDDEN', async () => {
      // u-1001 → u-1002，而 u-1002 已代理给 u-1001，形成环
      prisma.delegation.findMany.mockResolvedValue([
        { principalId: 'u-1002', agentId: 'u-1001' },
      ]);
      await expect(service.create('u-1001', baseInput())).rejects.toMatchObject(
        { code: 'FORBIDDEN' },
      );
    });

    it('创建成功写入代理与审计日志', async () => {
      prisma.delegation.findMany.mockResolvedValue([]);
      prisma.delegation.create.mockResolvedValue(delegationRow());

      const result = await service.create('u-1001', {
        ...baseInput(),
        scope: 'flow:6',
      });

      expect(result.id).toBe(5);
      const data = prisma.delegation.create.mock.calls[0][0].data;
      expect(data.scope).toBe('flow:6');
      expect(data.principalId).toBe('u-1001');
      expect(data.agentId).toBe('u-1002');
      const audit = prisma.auditLog.create.mock.calls[0][0].data;
      expect(audit.action).toBe('DELEGATION_CREATE');
      expect(audit.detail.agentId).toBe('u-1002');
    });
  });

  describe('list', () => {
    it('先清理过期代理再按条件查询', async () => {
      prisma.delegation.findMany.mockResolvedValue([delegationRow()]);

      const result = await service.list({
        principalId: 'u-1001',
        agentId: 'u-1002',
      });

      expect(result).toHaveLength(1);
      expect(prisma.delegation.updateMany).toHaveBeenCalledTimes(1);
      const args = prisma.delegation.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        principalId: 'u-1001',
        agentId: 'u-1002',
      });
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
    });

    it('不传条件时查询全部', async () => {
      await service.list({});
      expect(prisma.delegation.findMany.mock.calls[0][0].where).toEqual({});
    });
  });

  describe('revoke', () => {
    it('代理记录不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.delegation.findUnique.mockResolvedValue(null);
      await expect(service.revoke('u-1001', 5)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('非授权人且非管理员不能撤销', async () => {
      prisma.delegation.findUnique.mockResolvedValue(delegationRow());
      accounts.requireUser.mockResolvedValue(agent);
      await expect(service.revoke('u-1002', 5)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('已非生效状态时直接返回状态，不重复撤销', async () => {
      prisma.delegation.findUnique.mockResolvedValue(
        delegationRow({ status: 'REVOKED' }),
      );
      const result = await service.revoke('u-1001', 5);
      expect(result).toEqual({
        message: '代理已不是生效状态',
        status: 'REVOKED',
      });
      expect(prisma.delegation.update).not.toHaveBeenCalled();
    });

    it('撤销成功写审计', async () => {
      prisma.delegation.findUnique.mockResolvedValue(delegationRow());
      prisma.delegation.update.mockResolvedValue(
        delegationRow({ status: 'REVOKED' }),
      );

      const result = await service.revoke('u-1001', 5);
      expect(result.status).toBe('REVOKED');
      expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe(
        'DELEGATION_REVOKE',
      );
    });

    it('管理员可以撤销他人的代理', async () => {
      prisma.delegation.findUnique.mockResolvedValue(delegationRow());
      prisma.delegation.update.mockResolvedValue(
        delegationRow({ status: 'REVOKED' }),
      );
      accounts.requireUser.mockResolvedValue(admin);

      await expect(service.revoke('admin', 5)).resolves.toMatchObject({
        status: 'REVOKED',
      });
    });
  });

  describe('findActiveDelegate / findDelegateRecord', () => {
    it('findActiveDelegate 只匹配生效中的代理', async () => {
      prisma.delegation.findFirst.mockResolvedValue(delegationRow());
      const result = await service.findActiveDelegate(
        'u-1001',
        'u-1002',
        6,
        't1',
      );
      expect(result).toMatchObject({ id: 5 });
      const where = prisma.delegation.findFirst.mock.calls[0][0].where;
      expect(where.status).toBe('ACTIVE');
      expect(where.scope.in).toEqual(['ALL', 'flow:6', 'node:t1']);
    });

    it('findDelegateRecord 返回任意状态的最新记录', async () => {
      prisma.delegation.findFirst.mockResolvedValue(
        delegationRow({ status: 'EXPIRED' }),
      );
      const result = await service.findDelegateRecord(
        'u-1001',
        'u-1002',
        6,
        't1',
      );
      expect(result).toMatchObject({ status: 'EXPIRED' });
      const args = prisma.delegation.findFirst.mock.calls[0][0];
      expect(args.where.status).toBeUndefined();
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
    });
  });

  describe('expireOverdue', () => {
    it('把到期的 ACTIVE 代理置为 EXPIRED', async () => {
      prisma.delegation.updateMany.mockResolvedValue({ count: 3 });
      const result = await service.expireOverdue();
      expect(result).toEqual({ count: 3 });
      const args = prisma.delegation.updateMany.mock.calls[0][0];
      expect(args.where.status).toBe('ACTIVE');
      expect(args.data.status).toBe('EXPIRED');
    });
  });
});
