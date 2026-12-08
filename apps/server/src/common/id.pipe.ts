import {
  Injectable,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';
import { ApiError } from './api-error';

/**
 * 路径参数 id 校验。
 *
 * 解决的问题：Prisma 的 Int 主键收到 "nope" 这类字符串时会在 ORM 层抛错，
 * 被全局过滤器兜成 INTERNAL_ERROR(500)。这里在任何数据库调用之前先做格式校验，
 * 非法时返回 400 VALIDATION_FAILED，并带出字段位置与收到的原始值。
 */
@Injectable()
export class IdPipe implements PipeTransform<string, number> {
  transform(value: string, metadata: ArgumentMetadata): number {
    const raw = Array.isArray(value) ? value[0] : value;
    const text = String(raw ?? '').trim();
    if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text))) {
      const field = metadata.data ?? 'id';
      throw new ApiError('VALIDATION_FAILED', '路径参数 id 必须为正整数', [
        {
          field,
          reason: `收到的值为 "${text || '(空)'}"，只接受大于 0 的整数`,
          suggestion: `请改为 ${field}=1 这类整数后重试`,
        },
      ]);
    }
    return Number(text);
  }
}
