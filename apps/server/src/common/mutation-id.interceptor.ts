import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';

/**
 * 兼容两种幂等键传递方式：
 * 1. 请求体字段 clientMutationId（原约定）
 * 2. HTTP 头 client-mutation-id / x-client-mutation-id（于宏越前端自动注入）
 *
 * 只做归一化，不改变已有 body 字段的优先级。
 */
@Injectable()
export class MutationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      body?: unknown;
      headers: Record<string, string | string[] | undefined>;
    }>();
    const body = request.body;
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const target = body as Record<string, unknown>;
      if (!target.clientMutationId) {
        const header =
          request.headers['client-mutation-id'] ??
          request.headers['x-client-mutation-id'];
        if (typeof header === 'string' && header.trim()) {
          target.clientMutationId = header.trim();
        }
      }
    }
    return next.handle();
  }
}
