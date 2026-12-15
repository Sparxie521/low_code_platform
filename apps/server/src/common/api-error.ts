/**
 * 接口错误契约 A02（对《设计》V1.1 §错误处理，V05）。
 *
 * 统一约定：
 * 1. 响应体固定为 { error: { code, message, details?, requestId, timestamp, path } }
 * 2. HTTP 状态与业务错误码一一对应，客户端按 status → code → details 的顺序判定；
 * 3. 429 必须带 Retry-After 响应头；
 * 4. 无 HTTP 响应（断网 / 跨域 / 超时）由客户端归入 NETWORK_ERROR，不属于服务端错误码。
 *
 * 状态大类：2xx / 400 / 401 / 403 / 404 / 409 / 422 / 423 / 429 / 5xx
 * 业务错误码命名与《软件测试计划书》V1.1 §F.3（源自设计 §5.4.2）的 H01–H15 对齐；
 * 其余细粒度码归入对应 HTTP 大类，便于前端区分场景。见 ERROR_DEFS。
 */

export type ErrorCode =
  // —— 验收契约（测试计划 V1.1 §F.3 / 设计 §5.4.2，H01–H15）——
  | 'VALIDATION_ERROR' // 400  H01 发布引用不存在字段，及通用参数/业务校验失败
  | 'UNAUTHENTICATED' // 401  H02 未登录 / 会话失效
  | 'FORBIDDEN' // 403  H03 无权限
  | 'RESOURCE_NOT_FOUND' // 404  H04 资源不存在
  | 'REVISION_CONFLICT' // 409  H05 有效锁下提交旧 revision
  | 'TASK_ALREADY_COMPLETED' // 409  H06 任务已结束
  | 'TASK_STATE_CONFLICT' // 409  H07 转交中等状态冲突
  | 'TRANSFER_STATE_CONFLICT' // 409  H08 转交状态冲突
  | 'TRANSFER_EXPIRED' // 409  H09 转交已超时
  | 'IDEMPOTENCY_CONFLICT' // 409  H10 同幂等键请求体不同
  | 'PROXY_GRANT_EXPIRED' // 403  H11 代理授权已过期
  | 'EDIT_LOCK_INVALID' // 423  H12 编辑锁已失效 / 被强制解锁
  | 'RATE_LIMITED' // 429  H13 限流
  | 'INTERNAL_ERROR' // 500  H14 服务内部错误
  | 'SERVICE_UNAVAILABLE' // 503  H15 保存依赖暂不可用
  // —— 细粒度业务码（归入上述 HTTP 大类）——
  | 'INVALID_DSL' // 422  DSL 结构 / 发布规则校验不通过
  | 'INSTANCE_NOT_FOUND' // 404
  | 'TASK_NOT_FOUND' // 404
  | 'FLOW_NOT_FOUND' // 404
  | 'TASK_NOT_ASSIGNEE' // 403  非归属人且无有效代理
  | 'INSTANCE_NOT_RUNNING' // 409  实例已结束
  | 'EDIT_LOCK_CONFLICT' // 409  对象正被他人编辑（并发冲突）
  | 'VERSION_CONFLICT'; // 409  发布 / 删除等版本冲突（非 H 场景）

export interface ErrorDefinition {
  /** HTTP 状态码 */
  http: number;
  /** 默认中文提示 */
  message: string;
}

export const ERROR_DEFS: Record<ErrorCode, ErrorDefinition> = {
  VALIDATION_ERROR: { http: 400, message: '请求参数不合法' },
  INVALID_DSL: { http: 422, message: '流程定义校验不通过' },
  UNAUTHENTICATED: { http: 401, message: '未登录或登录已失效' },
  FORBIDDEN: { http: 403, message: '没有权限执行该操作' },
  RESOURCE_NOT_FOUND: { http: 404, message: '资源不存在' },
  INSTANCE_NOT_FOUND: { http: 404, message: '流程实例不存在' },
  TASK_NOT_FOUND: { http: 404, message: '任务不存在' },
  FLOW_NOT_FOUND: { http: 404, message: '流程定义不存在' },
  REVISION_CONFLICT: {
    http: 409,
    message: '版本已过期，请基于最新版本重新保存',
  },
  VERSION_CONFLICT: {
    http: 409,
    message: '版本冲突，请刷新后重试',
  },
  TASK_ALREADY_COMPLETED: {
    http: 409,
    message: '该任务已处理，请刷新后重试',
  },
  TASK_STATE_CONFLICT: { http: 409, message: '任务状态冲突，请刷新后重试' },
  TRANSFER_STATE_CONFLICT: {
    http: 409,
    message: '转交状态已变化，不能重复操作',
  },
  TRANSFER_EXPIRED: {
    http: 409,
    message: '转交已超时，任务已退回原审批人',
  },
  IDEMPOTENCY_CONFLICT: {
    http: 409,
    message: '幂等键冲突：同键请求体不一致',
  },
  TASK_NOT_ASSIGNEE: { http: 403, message: '该任务不属于当前用户' },
  PROXY_GRANT_EXPIRED: {
    http: 403,
    message: '代理授权已过期，不能代为处理',
  },
  INSTANCE_NOT_RUNNING: { http: 409, message: '流程实例已结束，不能再处理' },
  EDIT_LOCK_CONFLICT: { http: 409, message: '该对象正在被他人编辑' },
  EDIT_LOCK_INVALID: {
    http: 423,
    message: '编辑锁已失效，请重新获取后保存',
  },
  RATE_LIMITED: { http: 429, message: '请求过于频繁，请稍后再试' },
  SERVICE_UNAVAILABLE: { http: 503, message: '服务依赖暂不可用，请稍后重试' },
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
