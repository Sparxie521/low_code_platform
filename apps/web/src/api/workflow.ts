/** 后端流程接口的薄封装（开发时走 Vite 代理 /api → localhost:3000） */
const BASE = '/api';

import type { FormSchema } from '@lowcode/dsl-schema';

export interface PublishedApp {
  id: string;
  name: string;
  form: FormSchema;
  approvers: string[];
}

export interface TodoItemDto {
  taskId: string;
  instanceId: string;
  flowId: string;
  title: string;
  nodeName: string;
  applicant: string;
  formData: Record<string, unknown>;
  countersign?: { approved: number; total: number };
  createdAt: string;
}

export interface TaskDto {
  id: string;
  nodeId: string;
  nodeName: string;
  assignee: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LogDto {
  at: string;
  nodeName: string;
  action: 'start' | 'approve' | 'reject' | 'countersign-done';
  actor: string;
  comment?: string;
}

export interface InstanceDto {
  id: string;
  title: string;
  applicant: string;
  status: 'RUNNING' | 'COMPLETED' | 'REJECTED';
  currentNodeId: string | null;
  formData: Record<string, unknown>;
  tasks: TaskDto[];
  logs: LogDto[];
  createdAt: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!response.ok) {
    let message = `请求失败：${response.status}`;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (body.message)
        message = Array.isArray(body.message) ? body.message.join('，') : body.message;
    } catch {
      // 后端没返回 JSON 就用状态码
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export function createInstance(input: {
  title?: string;
  flowId?: string;
  applicant?: string;
  formData: Record<string, unknown>;
}): Promise<InstanceDto> {
  return request<InstanceDto>('/instances', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchPublishedApps(): Promise<PublishedApp[]> {
  return request<PublishedApp[]>('/published-apps');
}

export function fetchTodo(user: string): Promise<TodoItemDto[]> {
  return request<TodoItemDto[]>(`/my-todo?user=${encodeURIComponent(user)}`);
}

export function fetchInstance(id: string): Promise<InstanceDto> {
  return request<InstanceDto>(`/instances/${encodeURIComponent(id)}`);
}

export function actTask(input: {
  taskId: string;
  actor: string;
  action: 'approve' | 'reject';
  comment?: string;
}): Promise<InstanceDto> {
  return request<InstanceDto>(`/tasks/${encodeURIComponent(input.taskId)}/act`, {
    method: 'POST',
    body: JSON.stringify({
      actor: input.actor,
      action: input.action,
      comment: input.comment,
    }),
  });
}
