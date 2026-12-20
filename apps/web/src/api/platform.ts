import { requestJSON } from './errors';

/**
 * MySQL 后端（apps/server，3001）客户端。
 * Web 通过 Vite 代理 /platform-api → http://127.0.0.1:3001（见 vite.config.ts）。
 * 身份用 x-user-id 请求头传递（MySQL 后端按 User.username 校验）。
 */
const PLATFORM_BASE = '/platform-api/api';

export interface PlatformUser {
  id: number;
  username: string;
  realName?: string | null;
  role: string;
  status: string;
  departmentId?: number | null;
  departmentName?: string | null;
}

export interface PlatformFlow {
  id: number;
  name: string;
  formRef: number;
  version?: number;
  status?: string;
  createdBy?: string | null;
  dslJson: {
    id?: string;
    name?: string;
    nodes?: { id: string; name?: string; type: string }[];
    edges?: { from: string; to: string; condition?: string; default?: boolean }[];
  };
}

export interface PlatformForm {
  id: number;
  name: string;
  revision?: number;
  dslJson: {
    fields?: unknown[];
    description?: string;
    rules?: unknown[];
    schemaVersion?: string;
  };
}

export interface PlatformInstance {
  id: number;
  flowDefId: number;
  flowVersion?: number;
  status: string;
  currentNode?: string | null;
  formSnapshot?: Record<string, unknown>;
  flowSnapshot?: PlatformFlow['dslJson'];
  appKey?: string | null;
  startedBy?: string | null;
  ccRecords?: unknown[];
  createdAt?: string;
  finishedAt?: string | null;
  updatedAt?: string;
}

export interface PlatformFieldPermission {
  field: string;
  readonly?: boolean;
  hidden?: boolean;
}

export interface PlatformTask {
  id: number;
  taskId?: string;
  instanceId: number;
  nodeId: string;
  assignee: string;
  originAssignee?: string | null;
  batch: number;
  status: string;
  comment?: string;
  createdAt?: string;
}

export interface PlatformAuditLog {
  id?: number;
  actorId?: string | null;
  action: string;
  objectType?: string;
  objectId?: string;
  detail?: Record<string, unknown> | null;
  createdAt: string;
}

export interface PlatformCcRecord {
  at?: string;
  nodeId?: string;
  nodeName?: string;
  recipients?: string[];
}

export interface PlatformDetail {
  instance: PlatformInstance;
  tasks: PlatformTask[];
  flowSnapshot?: PlatformFlow['dslJson'];
  /** 当前节点的字段权限：未配置 readonly:false 的字段不可编辑，hidden 不可见 */
  fieldPermissions?: PlatformFieldPermission[];
  /** 原始审计记录（按 action / actorId / createdAt / detail 展示） */
  logs?: PlatformAuditLog[];
  ccRecords?: PlatformCcRecord[];
  publishedVersion?: {
    id: number;
    version: number;
    formVersion: number;
    flowVersion: number;
  } | null;
}

export interface PlatformTodoTask extends PlatformTask {
  /** 后端 my-todo 直接返回的展示字段（4f5fa68） */
  taskId?: string;
  title?: string;
  nodeName?: string;
  applicant?: string;
  formData?: Record<string, unknown>;
  /** 是否来自有效代理授权（assignee 是委托人，不是当前用户） */
  delegated?: boolean;
}

export interface PlatformDoneRow {
  taskId: string;
  instanceId: string;
  title: string;
  nodeName: string;
  status: 'APPROVED' | 'REJECTED' | 'ABSTAINED';
  comment?: string;
  handledAt: string;
  instanceStatus: string;
}

export interface PlatformTransferRequest {
  id: number;
  taskId: number;
  fromUser: string;
  toUser: string;
  reason?: string | null;
  status: string;
  createdAt?: string;
  expiresAt?: string;
  task?: PlatformTask | null;
  instance?: PlatformInstance | null;
}

export interface PlatformPublishedVersion {
  id: number;
  appKey?: string;
  version?: number;
  formVersion?: number;
  flowVersion?: number;
  formSnapshot?: { schemaVersion?: string; fields?: unknown[]; rules?: unknown[] };
}

export type PlatformAction = 'APPROVED' | 'REJECTED' | 'ABSTAINED';

function mutationId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `pl-${Date.now()}-${random}`;
}

function userHeaders(actor: string): Record<string, string> {
  return { 'x-user-id': actor };
}

export function listPlatformUsers(): Promise<PlatformUser[]> {
  return requestJSON<PlatformUser[]>(`${PLATFORM_BASE}/users`);
}

export function listPlatformFlows(): Promise<PlatformFlow[]> {
  return requestJSON<PlatformFlow[]>(`${PLATFORM_BASE}/flows`);
}

export function getPlatformForm(id: number): Promise<PlatformForm> {
  return requestJSON<PlatformForm>(`${PLATFORM_BASE}/forms/${id}`);
}

export function startPlatformInstance(input: {
  flowDefId: number;
  formData: Record<string, unknown>;
  actor: string;
}): Promise<PlatformInstance> {
  return requestJSON<PlatformInstance>(`${PLATFORM_BASE}/instances`, {
    method: 'POST',
    headers: userHeaders(input.actor),
    body: {
      flowDefId: input.flowDefId,
      formData: input.formData,
      clientMutationId: mutationId(),
    },
  });
}

/** 发布指针当前版本（未发布返回 null）；运行页用它取已发布表单快照（R22） */
export async function getPlatformPublishedCurrent(
  flowId: number,
): Promise<PlatformPublishedVersion | null> {
  try {
    return await requestJSON<PlatformPublishedVersion>(
      `${PLATFORM_BASE}/publish/current?appKey=${encodeURIComponent(`flow:${flowId}`)}`,
    );
  } catch {
    return null;
  }
}

export function getPlatformTodo(assignee: string): Promise<PlatformTodoTask[]> {
  return requestJSON<PlatformTodoTask[]>(
    `${PLATFORM_BASE}/my-todo?assignee=${encodeURIComponent(assignee)}`,
  );
}

/** 已办：本人审批 + 代理审批都由后端按实际操作人归属返回 */
export function getPlatformDone(assignee: string): Promise<PlatformDoneRow[]> {
  return requestJSON<PlatformDoneRow[]>(
    `${PLATFORM_BASE}/my-done?assignee=${encodeURIComponent(assignee)}`,
  );
}

export function getPlatformDetail(id: number): Promise<PlatformDetail> {
  return requestJSON<PlatformDetail>(`${PLATFORM_BASE}/instances/${id}`);
}

export function actPlatformTask(input: {
  taskId: number | string;
  actor: string;
  action: PlatformAction;
  /** 审批表单数据：未改动的字段可原样回传；有改动必须 readonly:false 且非 hidden */
  formData?: Record<string, unknown>;
  comment?: string;
}): Promise<
  Record<string, unknown> & { taskId?: number | string; result?: unknown; message?: string }
> {
  return requestJSON<
    Record<string, unknown> & { taskId?: number | string; result?: unknown; message?: string }
  >(`${PLATFORM_BASE}/tasks/${input.taskId}/act`, {
    method: 'POST',
    headers: userHeaders(input.actor),
    body: {
      action: input.action,
      clientMutationId: mutationId(),
      ...(input.formData !== undefined ? { formData: input.formData } : {}),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    },
  });
}

/** 撤销申请：仅发起人可撤销 RUNNING 实例；成功后实例状态 WITHDRAWN、所有待办取消 */
export function withdrawPlatformInstance(
  actor: string,
  instanceId: number | string,
): Promise<PlatformInstance> {
  return requestJSON<PlatformInstance>(`${PLATFORM_BASE}/instances/${instanceId}/withdraw`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: {},
  });
}

export function transferPlatformTask(input: {
  taskId: number;
  actor: string;
  targetUser: string;
  reason?: string;
}): Promise<{ message?: string; transferId?: number; expiresAt?: string }> {
  return requestJSON<{ message?: string; transferId?: number; expiresAt?: string }>(
    `${PLATFORM_BASE}/tasks/${input.taskId}/transfer`,
    {
      method: 'POST',
      headers: userHeaders(input.actor),
      body: { targetUser: input.targetUser, reason: input.reason },
    },
  );
}

/** 转交收件箱：当前用户待接受的转交申请 */
export function listPlatformTransfers(actor: string): Promise<PlatformTransferRequest[]> {
  return requestJSON<PlatformTransferRequest[]>(`${PLATFORM_BASE}/transfers`, {
    headers: userHeaders(actor),
  });
}

export function acceptPlatformTransfer(
  actor: string,
  transferId: number,
): Promise<{ message?: string }> {
  return requestJSON<{ message?: string }>(`${PLATFORM_BASE}/transfers/${transferId}/accept`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: {},
  });
}

export function rejectPlatformTransfer(
  actor: string,
  transferId: number,
): Promise<{ message?: string }> {
  return requestJSON<{ message?: string }>(`${PLATFORM_BASE}/transfers/${transferId}/reject`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: {},
  });
}

// ---------------------------------------------------------------------------
// R18：系统管理（用户 / 部门 / 角色 / 代理授权）
// ---------------------------------------------------------------------------

export interface PlatformRoleOption {
  value: string;
  label: string;
}

export interface PlatformDepartment {
  id: number;
  name: string;
  code?: string | null;
}

export interface PlatformUserInput {
  username?: string;
  realName?: string;
  role?: string;
  status?: string;
  departmentId?: number | null;
}

export interface PlatformUserRemoveResult {
  deleted: boolean;
  id?: number;
  username?: string;
  status?: string;
  references?: number;
  message?: string;
}

export interface PlatformDelegation {
  id: number;
  principalId: string;
  agentId: string;
  scope: string;
  startAt: string;
  endAt: string;
  status: string;
  createdBy?: string;
  createdAt?: string;
}

export interface PlatformDelegationInput {
  principalId: string;
  agentId: string;
  scope?: string;
  startAt?: string;
  endAt?: string;
}

export function listPlatformRoles(): Promise<PlatformRoleOption[]> {
  return requestJSON<PlatformRoleOption[]>(`${PLATFORM_BASE}/roles`);
}

export function listPlatformDepartments(): Promise<PlatformDepartment[]> {
  return requestJSON<PlatformDepartment[]>(`${PLATFORM_BASE}/departments`);
}

export function createPlatformUser(actor: string, input: PlatformUserInput): Promise<PlatformUser> {
  return requestJSON<PlatformUser>(`${PLATFORM_BASE}/users`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: input,
  });
}

export function updatePlatformUser(
  actor: string,
  id: number,
  input: PlatformUserInput,
): Promise<PlatformUser> {
  return requestJSON<PlatformUser>(`${PLATFORM_BASE}/users/${id}`, {
    method: 'PUT',
    headers: userHeaders(actor),
    body: input,
  });
}

/** R18：无引用 → 物理删除；有历史引用 → 仅停用（返回 deleted=false） */
export function removePlatformUser(actor: string, id: number): Promise<PlatformUserRemoveResult> {
  return requestJSON<PlatformUserRemoveResult>(`${PLATFORM_BASE}/users/${id}`, {
    method: 'DELETE',
    headers: userHeaders(actor),
  });
}

export function createPlatformDepartment(
  actor: string,
  input: { name: string; code?: string },
): Promise<PlatformDepartment> {
  return requestJSON<PlatformDepartment>(`${PLATFORM_BASE}/departments`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: input,
  });
}

export function updatePlatformDepartment(
  actor: string,
  id: number,
  input: { name?: string; code?: string },
): Promise<PlatformDepartment> {
  return requestJSON<PlatformDepartment>(`${PLATFORM_BASE}/departments/${id}`, {
    method: 'PUT',
    headers: userHeaders(actor),
    body: input,
  });
}

export function deletePlatformDepartment(actor: string, id: number): Promise<{ message?: string }> {
  return requestJSON<{ message?: string }>(`${PLATFORM_BASE}/departments/${id}`, {
    method: 'DELETE',
    headers: userHeaders(actor),
  });
}

export function listPlatformDelegations(): Promise<PlatformDelegation[]> {
  return requestJSON<PlatformDelegation[]>(`${PLATFORM_BASE}/delegations`);
}

export function createPlatformDelegation(
  actor: string,
  input: PlatformDelegationInput,
): Promise<PlatformDelegation> {
  return requestJSON<PlatformDelegation>(`${PLATFORM_BASE}/delegations`, {
    method: 'POST',
    headers: userHeaders(actor),
    body: input,
  });
}

export function revokePlatformDelegation(
  actor: string,
  id: number,
): Promise<PlatformDelegation & { message?: string }> {
  return requestJSON<PlatformDelegation & { message?: string }>(
    `${PLATFORM_BASE}/delegations/${id}/revoke`,
    { method: 'POST', headers: userHeaders(actor), body: {} },
  );
}
