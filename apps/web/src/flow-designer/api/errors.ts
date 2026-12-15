/**
 * 客户端错误契约（A02 / V05），与 apps/api/src/common/api-error.ts 对齐。
 *
 * 判定顺序（固定，不可调换）：
 *   1. 无 HTTP 响应（断网 / 超时 / 跨域）→ NETWORK_ERROR
 *   2. 响应体带 error.code → 以服务端错误码为准（同码可带不同 message，即「同键异体」）
 *   3. 否则按 HTTP 状态兜底映射（401/403/404/409/422/429/5xx）
 *   4. 429 额外读取 Retry-After
 *
 * 多条件：error.details 是数组，逐条展示，不合并成一句。
 *
 * 统一请求头（与后端约定）：
 *   - x-user-id：当前用户，默认 u-1001（后端未传时的默认值）
 *   - client-mutation-id：幂等 key，POST/PATCH/PUT/DELETE 自动生成，重试时传同一个
 */

import { getUserId } from '../config';

export type ApiErrorCode =
  | 'VALIDATION_FAILED'
  | 'INVALID_DSL'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INSTANCE_NOT_FOUND'
  | 'TASK_NOT_FOUND'
  | 'FLOW_NOT_FOUND'
  | 'TASK_ALREADY_HANDLED'
  | 'TASK_NOT_ASSIGNEE'
  | 'INSTANCE_NOT_RUNNING'
  | 'EDIT_LOCK_CONFLICT'
  | 'VERSION_CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'RESOURCE_NOT_FOUND'
  | 'REVISION_CONFLICT'
  | 'TASK_ALREADY_COMPLETED'
  | 'TASK_STATE_CONFLICT'
  | 'TRANSFER_STATE_CONFLICT'
  | 'TRANSFER_EXPIRED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PROXY_GRANT_EXPIRED'
  | 'EDIT_LOCK_INVALID'
  | 'SERVICE_UNAVAILABLE';

/**
 * 错误明细，馨悦后端可能带 line / column（DSL 校验定位）。
 * ApiClientError.details 是数组，前端遍历逐条展示。
 */
export interface ApiErrorDetail {
  field?: string;
  reason: string;
  /** 可选：DSL 源码行号（1-based） */
  line?: number;
  /** 可选：DSL 源码列号（1-based） */
  column?: number;
  suggestion?: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string;
  timestamp?: string;
  path?: string;
}

export class ApiClientError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;
  /** 429 的 Retry-After，单位秒 */
  readonly retryAfter?: number;

  constructor(params: {
    code: ApiErrorCode;
    message: string;
    status: number;
    details?: ApiErrorDetail[];
    requestId?: string;
    retryAfter?: number;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.code = params.code;
    this.status = params.status;
    this.details = params.details ?? [];
    this.requestId = params.requestId;
    this.retryAfter = params.retryAfter;
  }

  /**
   * 给用户看的一句话 + 可复制的排查信息。
   * details 非空时逐条展示（含 line/column 坐标），方便快速定位。
   */
  toDisplay(): string {
    const parts = [this.message];
    if (this.details.length > 0) {
      for (const d of this.details) {
        const loc =
          d.line !== undefined
            ? d.column !== undefined
              ? `@L${d.line}:${d.column}`
              : `@L${d.line}`
            : '';
        const where = d.field ? `${d.field}${loc}` : loc;
        const suggestion = d.suggestion ? `（建议：${d.suggestion}）` : '';
        parts.push(`- ${where ? `${where}: ` : ''}${d.reason}${suggestion}`);
      }
    }
    if (this.retryAfter !== undefined) parts.push(`请 ${this.retryAfter} 秒后重试`);
    parts.push(`[${this.code}]`);
    if (this.requestId) parts.push(`requestId: ${this.requestId}`);
    return parts.join('\n');
  }
}

const STATUS_TO_CODE: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'VERSION_CONFLICT',
  422: 'INVALID_DSL',
  429: 'RATE_LIMITED',
  423: 'EDIT_LOCK_INVALID',
  503: 'SERVICE_UNAVAILABLE',
};

const KNOWN_CODES = new Set<string>([
  'VALIDATION_FAILED',
  'INVALID_DSL',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'INSTANCE_NOT_FOUND',
  'TASK_NOT_FOUND',
  'FLOW_NOT_FOUND',
  'TASK_ALREADY_HANDLED',
  'TASK_NOT_ASSIGNEE',
  'INSTANCE_NOT_RUNNING',
  'EDIT_LOCK_CONFLICT',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'NETWORK_ERROR',
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'RESOURCE_NOT_FOUND',
  'REVISION_CONFLICT',
  'TASK_ALREADY_COMPLETED',
  'TASK_STATE_CONFLICT',
  'TRANSFER_STATE_CONFLICT',
  'TRANSFER_EXPIRED',
  'IDEMPOTENCY_CONFLICT',
  'PROXY_GRANT_EXPIRED',
  'EDIT_LOCK_INVALID',
  'SERVICE_UNAVAILABLE',
]);

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  // HTTP-date 形式
  const at = Date.parse(header);
  if (!Number.isNaN(at)) {
    return Math.max(0, Math.round((at - Date.now()) / 1000));
  }
  return undefined;
}

/** 从任意响应还原成客户端错误对象 */
export function toApiClientError(
  status: number,
  body: unknown,
  retryAfter?: number,
): ApiClientError {
  const payload =
    body && typeof body === 'object' && 'error' in body
      ? ((body as { error?: unknown }).error as ApiErrorBody | undefined)
      : (body as ApiErrorBody | undefined);

  const rawCode = payload?.code;
  const code: ApiErrorCode =
    rawCode && KNOWN_CODES.has(rawCode)
      ? (rawCode as ApiErrorCode)
      : (STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED'));

  return new ApiClientError({
    code,
    message: payload?.message || defaultMessage(code, status),
    status,
    details: Array.isArray(payload?.details) ? payload!.details! : [],
    requestId: payload?.requestId,
    retryAfter,
  });
}

function defaultMessage(code: ApiErrorCode, status: number): string {
  switch (code) {
    case 'NETWORK_ERROR':
      return '网络不可达：后端未启动、地址错误或被跨域拦截';
    case 'UNAUTHORIZED':
      return '未登录或登录已失效，请重新登录';
    case 'FORBIDDEN':
      return '没有权限执行该操作';
    case 'NOT_FOUND':
    case 'INSTANCE_NOT_FOUND':
    case 'TASK_NOT_FOUND':
    case 'FLOW_NOT_FOUND':
      return '请求的资源不存在';
    case 'TASK_ALREADY_HANDLED':
      return '该任务已被处理，请刷新后重试';
    case 'TASK_NOT_ASSIGNEE':
      return '该任务不属于当前用户';
    case 'INSTANCE_NOT_RUNNING':
      return '流程实例已结束，不能再处理';
    case 'EDIT_LOCK_CONFLICT':
      return '该对象正在被他人编辑';
    case 'VERSION_CONFLICT':
      return '版本已过期，请基于最新版本重新保存';
    case 'INVALID_DSL':
      return '流程定义校验不通过';
    case 'RATE_LIMITED':
      return '请求过于频繁，请稍后再试';
    case 'INTERNAL_ERROR':
      return '服务内部错误';
    default:
      return `请求失败（HTTP ${status}）`;
  }
}

function isMutationMethod(method: string | undefined): boolean {
  if (!method) return false;
  const m = method.toUpperCase();
  return m === 'POST' || m === 'PATCH' || m === 'PUT' || m === 'DELETE';
}

/**
 * 接受 body 为普通对象（会自动 JSON.stringify），同时也接受标准 BodyInit（FormData 等）。
 * 普通 RequestInit.body 类型只接受 BodyInit，不接受 object。
 */
export type JsonRequestInit = Omit<RequestInit, 'body' | 'headers'> & {
  body?: unknown;
  headers?: HeadersInit;
};

function makeHeaders(init?: JsonRequestInit): HeadersInit {
  const existing = init?.headers;
  const headers = new Headers(existing as HeadersInit | undefined);

  // 必须：x-user-id
  if (!headers.has('x-user-id')) {
    headers.set('x-user-id', getUserId());
  }

  // 幂等 key：只对写请求加；馨悦后端 client-mutation-id / x-client-mutation-id 都认，双写
  const method = init?.method;
  if (isMutationMethod(method)) {
    const existing = headers.get('client-mutation-id') ?? headers.get('x-client-mutation-id');
    const idempotencyKey = existing ?? `fd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    headers.set('client-mutation-id', idempotencyKey);
    headers.set('x-client-mutation-id', idempotencyKey);
  }

  return headers;
}

/** 统一的 JSON 请求封装：负责错误契约解析，业务代码只关心成功数据 */
export async function requestJSON<T>(url: string, init?: JsonRequestInit): Promise<T> {
  const headers = new Headers(makeHeaders(init));
  const userBody = init?.body;

  // body 是普通对象/数组时自动 JSON.stringify，否则原样透传（FormData / string / null 等）
  let finalBody: BodyInit | null | undefined = undefined;
  if (userBody !== undefined) {
    if (
      typeof userBody === 'string' ||
      userBody instanceof FormData ||
      userBody instanceof URLSearchParams ||
      userBody instanceof Blob ||
      userBody instanceof ArrayBuffer ||
      userBody === null
    ) {
      finalBody = userBody as BodyInit | null;
    } else {
      finalBody = JSON.stringify(userBody);
      if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    }
  }

  const finalInit: RequestInit = {
    ...init,
    headers,
    body: finalBody,
  };

  let response: Response;
  try {
    response = await fetch(url, finalInit);
  } catch (error) {
    throw new ApiClientError({
      code: 'NETWORK_ERROR',
      message: `网络不可达：${error instanceof Error ? error.message : String(error)}`,
      status: 0,
    });
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { message: text.slice(0, 200) };
    }
  }

  if (!response.ok) {
    throw toApiClientError(
      response.status,
      body,
      parseRetryAfter(response.headers.get('Retry-After')),
    );
  }

  return body as T;
}
