/**
 * 接口错误契约 A02（对《设计》V1.1 §错误处理，V05）。
 *
 * 统一约定：
 * 1. 响应体固定为 { error: { code, message, details?, requestId, timestamp, path } }
 * 2. HTTP 状态与业务错误码一一对应，客户端按 status → code → details 的顺序判定；
 * 3. 429 必须带 Retry-After 响应头；
 * 4. 无 HTTP 响应（断网 / 跨域 / 超时）由客户端归入 NETWORK_ERROR，不属于服务端错误码。
 *
 * 9 类状态：2xx / 400 / 401 / 403 / 404 / 409 / 422 / 429 / 5xx
 * 15 个错误码：见 ERROR_DEFS。
 */

export type ErrorCode =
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
  | 'INTERNAL_ERROR';

export interface ErrorDefinition {
  /** HTTP 状态码 */
  http: number;
  /** 默认中文提示 */
  message: string;
}

export const ERROR_DEFS: Record<ErrorCode, ErrorDefinition> = {
  VALIDATION_FAILED: { http: 400, message: '请求参数不合法' },
  INVALID_DSL: { http: 422, message: '流程定义校验不通过' },
  UNAUTHORIZED: { http: 401, message: '未登录或登录已失效' },
  FORBIDDEN: { http: 403, message: '没有权限执行该操作' },
  NOT_FOUND: { http: 404, message: '资源不存在' },
  INSTANCE_NOT_FOUND: { http: 404, message: '流程实例不存在' },
  TASK_NOT_FOUND: { http: 404, message: '任务不存在' },
  FLOW_NOT_FOUND: { http: 404, message: '流程定义不存在' },
  TASK_ALREADY_HANDLED: { http: 409, message: '该任务已被处理，请刷新后重试' },
  TASK_NOT_ASSIGNEE: { http: 403, message: '该任务不属于当前用户' },
  INSTANCE_NOT_RUNNING: { http: 409, message: '流程实例已结束，不能再处理' },
  EDIT_LOCK_CONFLICT: { http: 409, message: '该对象正在被他人编辑' },
  VERSION_CONFLICT: {
    http: 409,
    message: '版本已过期，请基于最新版本重新保存',
  },
  RATE_LIMITED: { http: 429, message: '请求过于频繁，请稍后再试' },
  INTERNAL_ERROR: { http: 500, message: '服务内部错误' },
};

export interface ErrorDetail {
  /** 字段路径或参数名，例如 fields[2].name / id */
  field?: string;
  /** 面向使用者的错误原因 */
  reason: string;
  /** 源码编辑场景的行号（从 1 开始） */
  line?: number;
  /** 源码编辑场景的列号（从 1 开始） */
  column?: number;
  /** 修复建议 */
  suggestion?: string;
  /** Ajv 命中的关键字，便于前端分类展示 */
  keyword?: string;
}

/** 业务异常：携带错误码、明细与可选 Retry-After（秒） */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details?: ErrorDetail[];
  readonly retryAfter?: number;

  constructor(
    code: ErrorCode,
    message?: string,
    details?: ErrorDetail[],
    retryAfter?: number,
  ) {
    super(message ?? ERROR_DEFS[code].message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }

  get http(): number {
    return ERROR_DEFS[this.code].http;
  }
}

/** 判断某个异常是否是业务异常 */
export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
