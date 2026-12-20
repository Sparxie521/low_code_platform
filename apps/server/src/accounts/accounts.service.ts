import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';

const ROLES = new Set(['user', 'approver', 'admin']);
const STATUSES = new Set(['ACTIVE', 'DISABLED']);

export interface UserInput {
  username?: string;
  realName?: string;
  role?: string;
  status?: string;
  departmentId?: number | null;
}

export interface CatalogInput {
  code?: string;
  name?: string;
  username?: string;
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /** 解析身份：支持用户名或数字 id；未提供身份时返回 null（R01：不再默认演示账号 u-1001）。 */
  async resolveActor(actorRef?: string, includeDepartment = false) {
    const ref = actorRef?.trim();
    if (!ref) return null;
    const numeric = /^\d+$/.test(ref) ? Number(ref) : undefined;
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ username: ref }, ...(numeric ? [{ id: numeric }] : [])] },
      include: { department: includeDepartment },
    });
    return user;
  }

  async requireUser(actorRef?: string, includeDepartment = false) {
    const user = await this.resolveActor(actorRef, includeDepartment);
    if (!user) throw new ApiError('UNAUTHENTICATED', '当前用户不存在或未登录');
    if (user.status !== 'ACTIVE')
      throw new ApiError('UNAUTHENTICATED', '当前账号已停用');
    return user;
  }

  async requireAdmin(actorRef?: string) {
    const user = await this.requireUser(actorRef);
    if (user.role !== 'admin')
      throw new ApiError('FORBIDDEN', '只有管理员可以执行该操作');
    return user;
  }

  async getMe(actorRef?: string) {
    const user = await this.requireUser(actorRef, true);
    return this.toPublicUser(user);
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { id: 'asc' },
      include: { department: true },
    });
    return users.map((user) => this.toPublicUser(user));
  }

  async createUser(actorRef: string | undefined, input: UserInput) {
    await this.requireAdmin(actorRef);
    this.validateUserInput(input, true);
    await this.assertDepartment(input.departmentId ?? null);
    const exists = await this.prisma.user.findUnique({
      where: { username: input.username! },
    });
    if (exists) {
      throw new ApiError('VALIDATION_ERROR', '用户名已存在', [
        { field: 'username', reason: `"${input.username}" 已被占用` },
      ]);
    }
    const role = await this.resolveRole(input.role ?? 'user');
    const user = await this.mutateCatalog(() =>
      this.prisma.user.create({
        data: {
          username: input.username!,
          realName: input.realName ?? null,
          role,
          status: input.status ?? 'ACTIVE',
          departmentId: input.departmentId ?? null,
        },
        include: { department: true },
      }),
    );
    return this.toPublicUser(user);
  }

  async updateUser(actorRef: string | undefined, id: number, input: UserInput) {
    await this.requireAdmin(actorRef);
    this.validateUserInput(input, false);
    await this.assertDepartment(input.departmentId ?? null);
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new ApiError('RESOURCE_NOT_FOUND', '用户不存在');
    if (input.username && input.username !== existing.username) {
      await this.assertUnusedAssignee('user', existing.username);
      const conflict = await this.prisma.user.findUnique({
        where: { username: input.username },
      });
      if (conflict) {
        throw new ApiError('VALIDATION_ERROR', '用户名已存在', [
          { field: 'username', reason: '用户名必须唯一' },
        ]);
      }
    }
    const role =
      input.role === undefined ? undefined : await this.resolveRole(input.role);
    const user = await this.mutateCatalog(() =>
      this.prisma.user.update({
        where: { id },
        data: {
          ...(input.username !== undefined ? { username: input.username } : {}),
          ...(input.realName !== undefined ? { realName: input.realName } : {}),
          ...(role !== undefined ? { role } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.departmentId !== undefined
            ? { departmentId: input.departmentId }
            : {}),
        },
        include: { department: true },
      }),
    );
    return this.toPublicUser(user);
  }

  async listRoles() {
    const rows = await this.prisma.role.findMany({ orderBy: { id: 'asc' } });
    return rows.map((row) => this.roleOption(row));
  }

  async createRole(actor: string | undefined, input: CatalogInput) {
    await this.requireAdmin(actor);
    const row = await this.mutateCatalog(() =>
      this.prisma.role.create({
        data: {
          code: this.catalogCode(input.code),
          name: this.catalogName(input.name),
        },
      }),
    );
    return this.roleOption(row);
  }

  async updateRole(actor: string | undefined, id: number, input: CatalogInput) {
    await this.requireAdmin(actor);
    const row = await this.mutateCatalog(() =>
      this.prisma.role.update({
        where: { id },
        data: { name: this.catalogName(input.name) },
      }),
    );
    return this.roleOption(row);
  }

  async deleteRole(actor: string | undefined, id: number) {
    await this.requireAdmin(actor);
    const row = await this.prisma.role.findUnique({ where: { id } });
    if (!row) throw new ApiError('RESOURCE_NOT_FOUND', '角色不存在');
    if (ROLES.has(row.code))
      throw new ApiError('VERSION_CONFLICT', '内置角色不能删除');
    await this.assertUnusedAssignee('role', row.code);
    await this.mutateCatalog(() => this.prisma.role.delete({ where: { id } }));
    return { deleted: true };
  }

  listAssigneeSources() {
    return this.prisma.assigneeSource.findMany({
      orderBy: { id: 'asc' },
      include: { user: { select: { username: true } } },
    });
  }

  async createAssigneeSource(actor: string | undefined, input: CatalogInput) {
    await this.requireAdmin(actor);
    const user = await this.requireUser(input.username);
    return this.mutateCatalog(() =>
      this.prisma.assigneeSource.create({
        data: {
          code: this.catalogCode(input.code),
          name: this.catalogName(input.name),
          userId: user.id,
        },
      }),
    );
  }

  async updateAssigneeSource(
    actor: string | undefined,
    id: number,
    input: CatalogInput,
  ) {
    await this.requireAdmin(actor);
    const user =
      input.username === undefined
        ? undefined
        : await this.requireUser(input.username);
    return this.mutateCatalog(() =>
      this.prisma.assigneeSource.update({
        where: { id },
        data: { name: this.catalogName(input.name), userId: user?.id },
      }),
    );
  }

  async deleteAssigneeSource(actor: string | undefined, id: number) {
    await this.requireAdmin(actor);
    const row = await this.prisma.assigneeSource.findUnique({ where: { id } });
    if (!row) throw new ApiError('RESOURCE_NOT_FOUND', '审批人来源不存在');
    await this.assertUnusedAssignee('catalog', row.code);
    await this.mutateCatalog(() =>
      this.prisma.assigneeSource.delete({ where: { id } }),
    );
    return { deleted: true };
  }

  /**
   * R18/FT-19：删除用户。
   * - 无任何业务引用 → 物理删除（不再以 DISABLED 留在列表里）；
   * - 有历史任务/审批/审计/代理等引用 → 拒绝直接删除（409 VERSION_CONFLICT），原记录与引用保留；
   *   如需禁止其继续处理，另用 updateUser 置为 DISABLED（停用）。
   */
  async removeUser(actorRef: string | undefined, id: number) {
    const actor = await this.requireAdmin(actorRef);
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new ApiError('RESOURCE_NOT_FOUND', '用户不存在');
    if (user.username === actor.username) {
      throw new ApiError('VALIDATION_ERROR', '不能删除当前登录的管理员账号', [
        { field: 'id', reason: '不能删除自己' },
      ]);
    }
    const u = user.username;
    const [
      tasks,
      instances,
      audits,
      transfers,
      delegations,
      locks,
      forms,
      flows,
      published,
    ] = await Promise.all([
      this.prisma.task.count({
        where: { OR: [{ assignee: u }, { originAssignee: u }] },
      }),
      this.prisma.flowInstance.count({ where: { startedBy: u } }),
      this.prisma.auditLog.count({ where: { actorId: u } }),
      this.prisma.transferRequest.count({
        where: { OR: [{ fromUser: u }, { toUser: u }] },
      }),
      this.prisma.delegation.count({
        where: { OR: [{ principalId: u }, { agentId: u }] },
      }),
      this.prisma.editLock.count({ where: { ownerId: u } }),
      this.prisma.formDefinition.count({ where: { createdBy: u } }),
      this.prisma.flowDefinition.count({ where: { createdBy: u } }),
      this.prisma.publishedVersion.count({ where: { publishedBy: u } }),
    ]);
    const references =
      tasks +
      instances +
      audits +
      transfers +
      delegations +
      locks +
      forms +
      flows +
      published;
    if (references > 0) {
      // FT-19：已被业务数据引用的用户一律拒绝直接删除，原记录与引用保留（需要时另行「停用」）
      throw new ApiError(
        'VERSION_CONFLICT',
        '该用户已被业务数据引用，不能删除；如需禁止其继续处理，请改为停用',
        [
          {
            field: 'id',
            reason: `仍有 ${references} 条历史记录（任务/实例/审计/转交/代理/表单/流程/发布等）`,
            suggestion: '保留记录以便追溯；可在用户列表中对该用户点「停用」',
          },
        ],
      );
    }
    await this.assertUnusedAssignee('user', u);
    await this.mutateCatalog(() => this.prisma.user.delete({ where: { id } }));
    return {
      deleted: true,
      id: user.id,
      username: user.username,
      references: 0,
      message: '用户已删除',
    };
  }

  /** 用户有历史任务时不物理删除，改为停用，保证审批记录可追溯。 */
  async disableUser(actorRef: string | undefined, id: number) {
    await this.requireAdmin(actorRef);
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new ApiError('RESOURCE_NOT_FOUND', '用户不存在');
    const updated = await this.prisma.user.update({
      where: { id },
      data: { status: 'DISABLED' },
      include: { department: true },
    });
    return {
      ...this.toPublicUser(updated),
      message: '已停用（保留历史审批记录）',
    };
  }

  async listDepartments() {
    return this.prisma.department.findMany({ orderBy: { id: 'asc' } });
  }

  async createDepartment(
    actorRef: string | undefined,
    body: { name?: string; code?: string },
  ) {
    await this.requireAdmin(actorRef);
    if (!body.name || !body.name.trim()) {
      throw new ApiError('VALIDATION_ERROR', '部门名称不能为空', [
        { field: 'name', reason: '必填' },
      ]);
    }
    return this.mutateCatalog(() =>
      this.prisma.department.create({
        data: { name: body.name.trim(), code: body.code?.trim() || null },
      }),
    );
  }

  async updateDepartment(
    actorRef: string | undefined,
    id: number,
    body: { name?: string; code?: string },
  ) {
    await this.requireAdmin(actorRef);
    const existing = await this.prisma.department.findUnique({ where: { id } });
    if (!existing) throw new ApiError('RESOURCE_NOT_FOUND', '部门不存在');
    if (
      existing.code &&
      body.code !== undefined &&
      body.code.trim() !== existing.code
    ) {
      await this.assertUnusedAssignee('department', existing.code);
    }
    return this.mutateCatalog(() =>
      this.prisma.department.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.code !== undefined
            ? { code: body.code.trim() || null }
            : {}),
        },
      }),
    );
  }

  async deleteDepartment(actorRef: string | undefined, id: number) {
    await this.requireAdmin(actorRef);
    const count = await this.prisma.user.count({ where: { departmentId: id } });
    if (count > 0) {
      throw new ApiError('VERSION_CONFLICT', '部门下仍有用户，不能删除', [
        { field: 'departmentId', reason: `仍有 ${count} 名用户属于该部门` },
      ]);
    }
    const department = await this.prisma.department.findUnique({
      where: { id },
    });
    if (department?.code)
      await this.assertUnusedAssignee('department', department.code);
    await this.mutateCatalog(() =>
      this.prisma.department.delete({ where: { id } }),
    );
    return { message: '删除成功' };
  }

  private validateUserInput(input: UserInput, requireUsername: boolean) {
    if (requireUsername && (!input.username || !input.username.trim())) {
      throw new ApiError('VALIDATION_ERROR', '用户名不能为空', [
        { field: 'username', reason: '必填' },
      ]);
    }
    if (input.status && !STATUSES.has(input.status)) {
      throw new ApiError('VALIDATION_ERROR', '状态取值不合法', [
        { field: 'status', reason: '只支持 ACTIVE / DISABLED' },
      ]);
    }
  }

  private async resolveRole(code: string) {
    if (ROLES.has(code)) return code;
    const role = await this.prisma.role.findUnique({ where: { code } });
    if (!role) throw new ApiError('VALIDATION_ERROR', '角色不存在');
    return role.code;
  }

  private roleOption(role: { id: number; code: string; name: string }) {
    return {
      id: role.id,
      value: role.code,
      label: role.name,
      builtin: ROLES.has(role.code),
    };
  }

  private catalogCode(code: string | undefined) {
    if (
      typeof code !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(code.trim())
    ) {
      throw new ApiError(
        'VALIDATION_ERROR',
        '标识必须以字母开头，可包含数字、下划线和连字符',
      );
    }
    return code.trim();
  }

  private catalogName(name: string | undefined) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 191) {
      throw new ApiError('VALIDATION_ERROR', '请输入有效名称');
    }
    return name.trim();
  }

  private async mutateCatalog<T>(mutate: () => Promise<T>) {
    try {
      return await mutate();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ApiError('VERSION_CONFLICT', '标识或名称已存在');
        if (error.code === 'P2003')
          throw new ApiError('VERSION_CONFLICT', '记录仍被引用或依赖已变化');
        if (error.code === 'P2025') throw new ApiError('RESOURCE_NOT_FOUND');
      }
      throw error;
    }
  }

  private async assertUnusedAssignee(source: string, value: string) {
    const [flows, versions, published] = await Promise.all([
      this.prisma.flowDefinition.findMany({ select: { dslJson: true } }),
      this.prisma.flowVersion.findMany({ select: { dslJson: true } }),
      this.prisma.publishedVersion.findMany({ select: { flowSnapshot: true } }),
    ]);
    const definitions = [
      ...flows.map((row) => row.dslJson),
      ...versions.map((row) => row.dslJson),
      ...published.map((row) => row.flowSnapshot),
    ];
    const isReferenced = definitions.some((definition) => {
      const nodes = (definition as { nodes?: unknown })?.nodes;
      if (!Array.isArray(nodes)) return false;
      return nodes.some((node) => {
        if (!node || typeof node !== 'object') return false;
        const configs = [
          node.assignee,
          ...(node.countersign?.assignees ?? []),
          ...(node.ccTo ?? []),
        ];
        return (
          configs.some(
            (item) =>
              item?.source === source &&
              typeof item.value === 'string' &&
              item.value.toLowerCase() === value.toLowerCase(),
          ) ||
          (source === 'user' &&
            Array.isArray(node.assignees) &&
            node.assignees.includes(value))
        );
      });
    });
    if (isReferenced)
      throw new ApiError(
        'VERSION_CONFLICT',
        '该记录已被流程引用，不能删除或变更标识',
      );
  }

  private async assertDepartment(departmentId: number | null) {
    if (departmentId === null || departmentId === undefined) return;
    const dept = await this.prisma.department.findUnique({
      where: { id: departmentId },
    });
    if (!dept) {
      throw new ApiError('VALIDATION_ERROR', '部门不存在', [
        { field: 'departmentId', reason: `未找到 id=${departmentId}` },
      ]);
    }
  }

  private toPublicUser(user: {
    id: number;
    username: string;
    realName: string | null;
    role: string;
    status: string;
    departmentId: number | null;
    department?: { id: number; name: string } | null;
  }) {
    return {
      id: user.id,
      username: user.username,
      realName: user.realName,
      role: user.role,
      status: user.status,
      departmentId: user.departmentId,
      departmentName: user.department?.name ?? null,
    };
  }
}
