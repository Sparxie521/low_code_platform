import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

describe('AccountsService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  let service: AccountsService;

  const userRow = (overrides: Record<string, unknown> = {}) => ({
    id: 2,
    username: 'u-1001',
    realName: '审批员甲',
    role: 'approver',
    status: 'ACTIVE',
    departmentId: 1,
    department: { id: 1, name: '研发部' },
    ...overrides,
  });

  const adminRow = () => userRow({ id: 1, username: 'admin', role: 'admin' });

  beforeEach(() => {
    prisma = {
      user: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        count: vi.fn(),
        delete: vi.fn(),
      },
      task: { count: vi.fn().mockResolvedValue(0) },
      flowInstance: { count: vi.fn().mockResolvedValue(0) },
      auditLog: { count: vi.fn().mockResolvedValue(0) },
      transferRequest: { count: vi.fn().mockResolvedValue(0) },
      delegation: { count: vi.fn().mockResolvedValue(0) },
      editLock: { count: vi.fn().mockResolvedValue(0) },
      formDefinition: { count: vi.fn().mockResolvedValue(0) },
      flowDefinition: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
      },
      flowVersion: { findMany: vi.fn().mockResolvedValue([]) },
      publishedVersion: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
      },
      role: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([
          { id: 1, code: 'user', name: '普通用户' },
          { id: 2, code: 'approver', name: '审批人' },
          { id: 3, code: 'admin', name: '系统管理员' },
        ]),
      },
      department: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    service = new AccountsService(prisma as unknown as PrismaService);
  });

  describe('resolveActor / requireUser / requireAdmin', () => {
    it('未传身份时不再默认演示账号 u-1001（R01）', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(service.resolveActor()).resolves.toBeNull();
      await expect(service.requireUser()).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
      });
      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    it('数字 id 会同时按 id 查询', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await service.resolveActor('2');
      expect(prisma.user.findFirst.mock.calls[0][0].where.OR).toEqual([
        { username: '2' },
        { id: 2 },
      ]);
    });

    it('用户不存在返回 UNAUTHENTICATED', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(service.requireUser('u-999')).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
      });
    });

    it('账号停用返回 UNAUTHENTICATED', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow({ status: 'DISABLED' }));
      await expect(service.requireUser('u-1001')).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
      });
    });

    it('有效账号返回用户', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(service.requireUser('u-1001')).resolves.toMatchObject({
        username: 'u-1001',
      });
    });

    it('非管理员调用 requireAdmin 返回 FORBIDDEN', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(service.requireAdmin('u-1001')).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('管理员通过 requireAdmin', async () => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
      await expect(service.requireAdmin('admin')).resolves.toMatchObject({
        role: 'admin',
      });
    });
  });

  describe('getMe / listUsers', () => {
    it('getMe 返回脱敏后的公开信息', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(service.getMe('u-1001')).resolves.toEqual({
        id: 2,
        username: 'u-1001',
        realName: '审批员甲',
        role: 'approver',
        status: 'ACTIVE',
        departmentId: 1,
        departmentName: '研发部',
      });
    });

    it('listUsers 映射部门名称，无部门时为 null', async () => {
      prisma.user.findMany.mockResolvedValue([
        userRow(),
        userRow({ id: 3, department: null, departmentId: null }),
      ]);
      const result = await service.listUsers();
      expect(result[0].departmentName).toBe('研发部');
      expect(result[1].departmentName).toBeNull();
    });
  });

  describe('createUser', () => {
    beforeEach(() => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
      prisma.department.findUnique.mockResolvedValue({ id: 1 });
    });

    it('非管理员不能创建用户', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(
        service.createUser('u-1001', { username: 'new' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('用户名为空返回 VALIDATION_ERROR', async () => {
      await expect(service.createUser('admin', {})).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('角色非法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.createUser('admin', { username: 'new', role: 'root' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('状态非法返回 VALIDATION_ERROR', async () => {
      await expect(
        service.createUser('admin', { username: 'new', status: 'SLEEP' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('部门不存在返回 VALIDATION_ERROR', async () => {
      prisma.department.findUnique.mockResolvedValue(null);
      await expect(
        service.createUser('admin', { username: 'new', departmentId: 99 }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('用户名重复返回 VALIDATION_ERROR', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      await expect(
        service.createUser('admin', { username: 'u-1001' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('创建成功返回公开信息', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue(userRow({ id: 9, username: 'new' }));

      const result = await service.createUser('admin', {
        username: 'new',
        realName: '新人',
        departmentId: 1,
      });
      expect(result.id).toBe(9);
      expect(prisma.user.create.mock.calls[0][0].data.role).toBe('user');
      expect(prisma.user.create.mock.calls[0][0].data.status).toBe('ACTIVE');
    });
  });

  describe('updateUser', () => {
    beforeEach(() => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
      prisma.department.findUnique.mockResolvedValue({ id: 1 });
    });

    it('非管理员不能修改用户', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(
        service.updateUser('u-1001', 2, { realName: 'x' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('用户不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.updateUser('admin', 99, { realName: 'x' }),
      ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    });

    it('改成已存在的用户名返回 VALIDATION_ERROR', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(userRow())
        .mockResolvedValueOnce(userRow({ id: 5, username: 'taken' }));
      await expect(
        service.updateUser('admin', 2, { username: 'taken' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('只更新传入的字段', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.user.update.mockResolvedValue(userRow({ realName: '新名' }));

      const result = await service.updateUser('admin', 2, { realName: '新名' });
      expect(result.realName).toBe('新名');
      const data = prisma.user.update.mock.calls[0][0].data;
      expect(data).toEqual({ realName: '新名' });
    });
  });

  describe('disableUser', () => {
    it('用户不存在返回 RESOURCE_NOT_FOUND', async () => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.disableUser('admin', 99)).rejects.toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
      });
    });

    it('停用成功并提示保留历史', async () => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.user.update.mockResolvedValue(userRow({ status: 'DISABLED' }));

      const result = await service.disableUser('admin', 2);
      expect(result.status).toBe('DISABLED');
      expect(result.message).toContain('保留历史审批记录');
    });
  });

  describe('removeUser / listRoles（R18）', () => {
    beforeEach(() => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
    });

    it('未引用用户物理删除并从列表消失', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      const result = await service.removeUser('admin', 2);
      expect(result.deleted).toBe(true);
      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 2 } });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('有历史引用的用户拒绝直接删除（409 VERSION_CONFLICT），记录与引用保留', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.task.count.mockResolvedValue(2);
      await expect(service.removeUser('admin', 2)).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
      });
      expect(prisma.user.delete).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('非管理员不能删除用户', async () => {
      prisma.user.findFirst.mockResolvedValue(userRow());
      await expect(service.removeUser('u-1001', 2)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('角色字典返回 user / approver / admin', async () => {
      expect((await service.listRoles()).map((r) => r.value)).toEqual([
        'user',
        'approver',
        'admin',
      ]);
    });
  });

  describe('departments', () => {
    beforeEach(() => {
      prisma.user.findFirst.mockResolvedValue(adminRow());
    });

    it('listDepartments 按 id 升序', async () => {
      prisma.department.findMany.mockResolvedValue([{ id: 1 }]);
      await service.listDepartments();
      expect(prisma.department.findMany.mock.calls[0][0].orderBy).toEqual({
        id: 'asc',
      });
    });

    it('部门名称为空返回 VALIDATION_ERROR', async () => {
      await expect(
        service.createDepartment('admin', { name: '  ' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('创建部门会去掉首尾空格', async () => {
      prisma.department.create.mockResolvedValue({ id: 3 });
      await service.createDepartment('admin', { name: ' 财务部 ', code: '' });
      const data = prisma.department.create.mock.calls[0][0].data;
      expect(data.name).toBe('财务部');
      expect(data.code).toBeNull();
    });

    it('更新不存在的部门返回 RESOURCE_NOT_FOUND', async () => {
      prisma.department.findUnique.mockResolvedValue(null);
      await expect(
        service.updateDepartment('admin', 99, { name: 'x' }),
      ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    });

    it('更新部门只改传入字段', async () => {
      prisma.department.findUnique.mockResolvedValue({ id: 1 });
      prisma.department.update.mockResolvedValue({ id: 1, name: '新名' });
      await service.updateDepartment('admin', 1, { name: '新名' });
      expect(prisma.department.update.mock.calls[0][0].data).toEqual({
        name: '新名',
      });
    });

    it('部门下仍有用户时禁止删除', async () => {
      prisma.user.count.mockResolvedValue(3);
      await expect(service.deleteDepartment('admin', 1)).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
      });
      expect(prisma.department.delete).not.toHaveBeenCalled();
    });

    it('部门无用户时删除成功', async () => {
      prisma.user.count.mockResolvedValue(0);
      prisma.department.delete.mockResolvedValue({ id: 1 });
      await expect(service.deleteDepartment('admin', 1)).resolves.toEqual({
        message: '删除成功',
      });
    });
  });
});
