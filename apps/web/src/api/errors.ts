/**
 * 客户端错误契约（A02 / V05），与 apps/api/src/common/api-error.ts 对齐。
 *
 * 判定顺序（固定）：无响应 → NETWORK_ERROR；有 error.code → 用服务端码；否则按 HTTP 状态兜底；
 * 429 额外读 Retry-After。details 逐条展示，不合并成一句。
 */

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
  | 'NETWORK_ERROR';

export interface ApiErrorDetail {
  field?: string;
  reason: string;
  line?: number;
  column?: number;
}

interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: ApiErrorDetail[];
  requestId?: string;
}

const STATUS_TO_CODE: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'VERSION_CONFLICT',
  422: 'INVALID_DSL',
  429: 'RATE_LIMITED',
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
]);

export class ApiClientError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;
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

  /** 给用户看的一句话 + 可复制的排查信息 */
  toDisplay(): string {
    const parts = [this.message];
    for (const detail of this.details) {
      const where = detail.field ? `${detail.field}: ` : '';
      parts.push(`- ${where}${detail.reason}`);
    }
    if (this.retryAfter !== undefined) parts.push(`请 ${this.retryAfter} 秒后重试`);
    parts.push(`[${this.code}]`);
    if (this.requestId) parts.push(`requestId: ${this.requestId}`);
    return parts.join('\n');
  }
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.round((at - Date.now()) / 1000));
}

function toApiClientError(status: number, body: unknown, retryAfter?: number): ApiClientError {
  const payload =
    body && typeof body === 'object' && 'error' in body
      ? ((body as { error?: ApiErrorBody }).error ?? {})
      : ((body as ApiErrorBody | undefined) ?? {});

  const code: ApiErrorCode =
    payload.code && KNOWN_CODES.has(payload.code)
      ? (payload.code as ApiErrorCode)
      : (STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED'));

  return new ApiClientError({
    code,
    message: payload.message || `请求失败（HTTP ${status}）`,
    status,
    details: Array.isArray(payload.details) ? payload.details : [],
    requestId: payload.requestId,
    retryAfter,
  });
}

export interface JsonRequestInit extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

/** 统一 JSON 请求：解析错误契约，业务代码只处理成功数据 */
export async function requestJSON<T>(url: string, init?: JsonRequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  let body: BodyInit | undefined;
  if (init?.body !== undefined) {
    if (typeof init.body === 'string' || init.body instanceof FormData) {
      body = init.body as BodyInit;
    } else {
      body = JSON.stringify(init.body);
      if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    }
  }

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, body });
  } catch (error) {
    throw new ApiClientError({
      code: 'NETWORK_ERROR',
      message: `网络不可达：${error instanceof Error ? error.message : String(error)}`,
      status: 0,
    });
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text.slice(0, 200) };
    }
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      url.startsWith('/platform-api/') &&
      !url.startsWith('/platform-api/api/auth/')
    ) {
      window.dispatchEvent(new Event('platform-session-expired'));
    }
    throw toApiClientError(
      response.status,
      payload,
      parseRetryAfter(response.headers.get('Retry-After')),
    );
  }
  return payload as T;
}
