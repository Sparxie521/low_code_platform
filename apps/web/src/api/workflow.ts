import type { FormSchema } from '@lowcode/dsl-schema';

import { requestJSON } from './errors';

/** 后端运行服务接口（apps/api，dev 分支 C 提供的契约） */
const BASE = '/api';

export type InstanceStatus = 'RUNNING' | 'COMPLETED' | 'REJECTED';
export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ABSTAINED' | 'CANCELLED';
export type TaskAction = 'approve' | 'reject' | 'abstain';

export interface UserDto {
  id: string;
  name: string;
  role: string;
}

export interface FieldPermission {
  field: string;
  readonly?: boolean;
  hidden?: boolean;
}

/** 已发布应用（发布后可在运行页选择并发起） */
export interface PublishedAppDto {
  id: string;
  name: string;
  form: FormSchema;
  approvers: string[];
}

export interface CcRecord {
  at: string;
  nodeId: string;
  nodeName: string;
  recipients: string[];
}

export interface TaskDto {
  id: string;
  instanceId: string;
  nodeId: string;
  nodeName: string;
  assignee: string;
  status: TaskStatus;
  batch: number;
  transferredFrom?: string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LogDto {
  at: string;
  nodeId: string;
  nodeName: string;
  action:
    | 'start'
    | 'approve'
    | 'reject'
    | 'abstain'
    | 'countersign-done'
    | 'countersign-failed'
    | 'cc'
    | 'rewind'
    | 'late-vote'
    | 'transfer';
  actor: string;
  comment?: string;
}

export interface InstanceDto {
  id: string;
  flowId: string;
  flowVersion: number;
  title: string;
  applicant: string;
  formData: Record<string, unknown>;
  currentNodeId: string | null;
  status: InstanceStatus;
  tasks: TaskDto[];
  logs: LogDto[];
  ccRecords: CcRecord[];
  createdAt: string;
  updatedAt: string;
  /** 当前节点的字段权限，运行页据此置灰 */
  fieldPermissions?: FieldPermission[];
}

export interface TodoItemDto {
  taskId: string;
  instanceId: string;
  title: string;
  nodeName: string;
  applicant: string;
  formData: Record<string, unknown>;
  countersign?: { approved: number; total: number };
  createdAt: string;
}

export interface DoneItemDto {
  taskId: string;
  instanceId: string;
  title: string;
  nodeName: string;
  status: 'APPROVED' | 'REJECTED' | 'ABSTAINED';
  comment?: string;
  handledAt: string;
  instanceStatus: InstanceStatus;
}

export function fetchUsers(): Promise<UserDto[]> {
  return requestJSON<UserDto[]>(`${BASE}/users`);
}

export function fetchTodo(assignee: string): Promise<TodoItemDto[]> {
  return requestJSON<TodoItemDto[]>(`${BASE}/my-todo?assignee=${encodeURIComponent(assignee)}`);
}

export function fetchDone(assignee: string): Promise<DoneItemDto[]> {
  return requestJSON<DoneItemDto[]>(`${BASE}/my-done?assignee=${encodeURIComponent(assignee)}`);
}

export function fetchInstance(id: string): Promise<InstanceDto> {
  return requestJSON<InstanceDto>(`${BASE}/instance/${encodeURIComponent(id)}`);
}

export function fetchPublishedApps(): Promise<PublishedAppDto[]> {
  return requestJSON<PublishedAppDto[]>(`${BASE}/published-apps`);
}

export function createInstance(input: {
  title?: string;
  applicant?: string;
  /** 已发布应用 ID；传了就按该应用的流程快照发起 */
  flowId?: string;
  formData: Record<string, unknown>;
}): Promise<InstanceDto> {
  return requestJSON<InstanceDto>(`${BASE}/instances`, { method: 'POST', body: input });
}

export function actTask(input: {
  taskId: string;
  actor: string;
  action: TaskAction;
  comment?: string;
  /** 审批人修改后的表单数据（只允许当前节点可编辑字段，服务端会校验越权） */
  formData?: Record<string, unknown>;
}): Promise<InstanceDto> {
  return requestJSON<InstanceDto>(`${BASE}/tasks/${encodeURIComponent(input.taskId)}/act`, {
    method: 'POST',
    body: {
      actor: input.actor,
      action: input.action,
      comment: input.comment,
      formData: input.formData,
    },
  });
}

export function transferTask(input: {
  taskId: string;
  actor: string;
  toUser: string;
  comment?: string;
}): Promise<InstanceDto> {
  return requestJSON<InstanceDto>(`${BASE}/tasks/${encodeURIComponent(input.taskId)}/transfer`, {
    method: 'POST',
    body: { actor: input.actor, toUser: input.toUser, comment: input.comment },
  });
}
