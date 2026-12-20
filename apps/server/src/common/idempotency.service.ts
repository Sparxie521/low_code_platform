import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { ApiError } from './api-error';
import { checksumOf } from './dsl-validator';

export interface IdempotentOptions<T> {
  /** 客户端幂等键；不传则只做普通事务 */
  key?: string;
  /** 作用域，便于排查：forms.save / publish / instance.start / task.act */
  scope: string;
  /** 参与请求体摘要计算的原始请求体 */
  body: unknown;
  /** 业务逻辑，必须使用传入的 tx，才能与幂等记录同事务提交 */
  execute: (tx: Prisma.TransactionClient) => Promise<T>;
}

/**
 * 持久化幂等（V11 / V12 / E2E-01b）。
 *
 * 同一 clientMutationId 只产生一次有效写入；重复请求返回首次结果。
 * 同键不同体会被拒绝（IDEMPOTENCY_CONFLICT），避免前端重试时误改数据。
 * 并发同键依赖 IdempotencyRecord.key 的唯一索引串行化。
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(options: IdempotentOptions<T>): Promise<T> {
    const { key, scope, body, execute } = options;
    if (!key) {
      return this.prisma.$transaction((tx) => execute(tx));
    }

    const requestHash = checksumOf(body);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.idempotencyRecord.findUnique({
            where: { key },
          });
          if (existing) {
            if (existing.requestHash !== requestHash) {
              throw new ApiError(
                'IDEMPOTENCY_CONFLICT',
                '幂等键重复但请求体不同，请使用新的 clientMutationId',
                [
                  {
                    field: 'clientMutationId',
                    reason: `键 ${key} 已用于另一次请求`,
                  },
                ],
              );
            }
            return this.readResponse<T>(existing.response);
          }

          await tx.idempotencyRecord.create({
            data: { key, scope, requestHash },
          });
          const result = await execute(tx);
          await tx.idempotencyRecord.update({
            where: { key },
            data: { response: this.toJson(result) },
          });
          return result;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          timeout: 20000,
        },
      );
    } catch (error) {
      // 并发同键：后到的事务会在唯一索引上失败，读取先到者结果即可。
      if (this.isIdempotencyDuplicate(error)) {
        const winner = await this.prisma.idempotencyRecord.findUnique({
          where: { key },
        });
        if (winner) {
          if (winner.requestHash !== requestHash) {
            throw new ApiError(
              'IDEMPOTENCY_CONFLICT',
              '幂等键重复但请求体不同，请使用新的 clientMutationId',
            );
          }
          return this.readResponse<T>(winner.response);
        }
      }
      throw error;
    }
  }

  /**
   * RT-02：只读查询已完成的幂等记录，用于「响应丢失后同键重试」在锁/版本号校验前回放原结果。
   * 命中且请求体一致 → { hit: true, response }；同键不同体 → 抛 IDEMPOTENCY_CONFLICT；
   * 无记录 / 作用域不同 / 记录未完成 → { hit: false }（交给正常流程处理）。
   */
  async findCompleted<T>(
    key: string | undefined,
    scope: string,
    body: unknown,
  ): Promise<{ hit: boolean; response?: T }> {
    if (!key) return { hit: false };
    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: { key },
    });
    if (!existing || existing.scope !== scope) return { hit: false };
    const requestHash = checksumOf(body);
    if (existing.requestHash !== requestHash) {
      throw new ApiError(
        'IDEMPOTENCY_CONFLICT',
        '幂等键重复但请求体不同，请使用新的 clientMutationId',
        [
          {
            field: 'clientMutationId',
            reason: `键 ${key} 已用于另一次请求`,
          },
        ],
      );
    }
    if (existing.response === null || existing.response === undefined)
      return { hit: false };
    return { hit: true, response: this.readResponse<T>(existing.response) };
  }

  private readResponse<T>(raw: Prisma.JsonValue | null): T {
    return (raw ?? null) as T;
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private isIdempotencyDuplicate(error: unknown): boolean {
    const code = (error as { code?: string }).code;
    if (code !== 'P2002') return false;
    const target = (error as { meta?: { target?: unknown } }).meta?.target;
    return String(target ?? '').includes('key');
  }
}
