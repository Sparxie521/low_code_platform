import { randomUUID } from 'node:crypto';

import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import {
  ApiError,
  ERROR_DEFS,
  isApiError,
  type ErrorCode,
  type ErrorDetail,
} from './api-error';

/** HTTP 状态 → 业务错误码（未显式抛 ApiError 的兜底映射） */
const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'RESOURCE_NOT_FOUND',
  409: 'VERSION_CONFLICT',
  422: 'INVALID_DSL',
  423: 'EDIT_LOCK_INVALID',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

/** 视为“依赖暂不可用”的 Prisma 错误码（连接不可达 / 超时 / 连接池耗尽 / 连接断开）→ 503（H15）。 */
const PRISMA_UNAVAILABLE_CODES = new Set(['P1001', 'P1008', 'P1017', 'P2024']);

function isDependencyUnavailable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: string }).name;
  if (
    name === 'PrismaClientInitializationError' ||
    name === 'PrismaClientRustPanicError'
  )
    return true;
  if (name === 'PrismaClientKnownRequestError') {
    const code = (err as { code?: string }).code;
    return typeof code === 'string' && PRISMA_UNAVAILABLE_CODES.has(code);
  }
  return false;
}

/**
 * 全局异常过滤器：把任何异常收敛成 A02 契约格式。
 * 响应体：{ error: { code, message, details?, requestId, timestamp, path } }
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const requestId =
      (request.headers['x-request-id'] as string | undefined)?.trim() ||
      `req-${randomUUID().slice(0, 8)}`;

    let status = 500;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = ERROR_DEFS.INTERNAL_ERROR.message;
    let details: ErrorDetail[] | undefined;
    let retryAfter: number | undefined;

    if (isApiError(exception)) {
      status = exception.http;
      code = exception.code;
      message = exception.message;
      details = exception.details;
      retryAfter = exception.retryAfter;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code =
        STATUS_TO_CODE[status] ??
        (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR');
      const payload = exception.getResponse();
      if (typeof payload === 'string') {
        message = payload;
      } else if (payload && typeof payload === 'object') {
        const raw = (payload as { message?: unknown; error?: unknown }).message;
        if (Array.isArray(raw)) {
          message = '请求参数不合法';
          details = raw.map((item) => ({ reason: String(item) }));
        } else if (typeof raw === 'string') {
          message = raw;
        } else {
          message = ERROR_DEFS[code].message;
        }
      }
    } else if (isDependencyUnavailable(exception)) {
      // 保存依赖（数据库）暂不可用 → 503 SERVICE_UNAVAILABLE（H15）
      status = 503;
      code = 'SERVICE_UNAVAILABLE';
      message = ERROR_DEFS.SERVICE_UNAVAILABLE.message;
    } else {
      this.logger.error(`Unhandled error for request ${requestId}`, exception);
    }

    if (code === 'RATE_LIMITED') {
      retryAfter = retryAfter ?? 1;
      response.setHeader('Retry-After', String(retryAfter));
    }
    response.setHeader('x-request-id', requestId);

    response.status(status).json({
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        requestId,
        timestamp: new Date().toISOString(),
        path: request.originalUrl ?? request.url,
      },
    });
  }
}

export { ApiError };
