import { PrismaService } from '../prisma/prisma.service';
import { checksumOf } from './dsl-validator';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tx: any;
  let service: IdempotencyService;

  beforeEach(() => {
    tx = {
      idempotencyRecord: {
        findUnique: vi.fn(),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      idempotencyRecord: { findUnique: vi.fn() },
      $transaction: vi.fn(
        (cb: (client: unknown) => Promise<unknown>, _opts?: unknown) => cb(tx),
      ),
    };
    service = new IdempotencyService(prisma as unknown as PrismaService);
  });

  it('不传幂等键时直接执行事务', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true });

    const result = await service.run({
      scope: 'forms.create',
      body: {},
      execute,
    });

    expect(result).toEqual({ ok: true });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(tx.idempotencyRecord.createMany).not.toHaveBeenCalled();
  });

  it('首次请求创建幂等记录并回写响应', async () => {
    tx.idempotencyRecord.findUnique.mockResolvedValue(null);
    const execute = vi.fn().mockResolvedValue({ id: 5, version: 1 });

    const result = await service.run({
      key: 'mut-1',
      scope: 'forms.create',
      body: { name: 'a' },
      execute,
    });

    expect(result).toEqual({ id: 5, version: 1 });
    expect(tx.idempotencyRecord.createMany).toHaveBeenCalledWith({
      data: expect.objectContaining({ key: 'mut-1', scope: 'forms.create' }),
    });
    expect(tx.idempotencyRecord.updateMany).toHaveBeenCalledWith({
      where: { key: 'mut-1' },
      data: { response: { id: 5, version: 1 } },
    });
  });

  it('事务使用 READ COMMITTED 隔离级别', async () => {
    tx.idempotencyRecord.findUnique.mockResolvedValue(null);
    await service.run({
      key: 'mut-1',
      scope: 'publish',
      body: {},
      execute: vi.fn().mockResolvedValue({}),
    });

    const opts = prisma.$transaction.mock.calls[0][1];
    expect(opts).toMatchObject({
      isolationLevel: 'ReadCommitted',
      timeout: 20000,
    });
  });

  it('同键同体重复请求返回首次结果，不重复执行', async () => {
    const first = { id: 9, version: 2 };
    const hash = 'HASH';
    // 用与首次相同的 body 计算 hash：通过先跑一次拿到真实 hash 太绕，
    // 这里直接让 findUnique 返回与本次 body 计算一致的记录。
    const probe = new IdempotencyService(prisma as unknown as PrismaService);
    tx.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    await probe.run({
      key: 'mut-2',
      scope: 'forms.update',
      body: { name: 'same' },
      execute: vi.fn().mockResolvedValue(first),
    });
    const storedHash = tx.idempotencyRecord.createMany.mock.calls[0][0].data
      .requestHash as string;
    expect(storedHash).not.toBe(hash);

    tx.idempotencyRecord.createMany.mockRejectedValueOnce({
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: { constraint: { index: 'IdempotencyRecord_key_key' } },
        },
      },
    });
    prisma.idempotencyRecord.findUnique.mockResolvedValue({
      key: 'mut-2',
      scope: 'forms.update',
      requestHash: storedHash,
      response: first,
    });
    const execute = vi.fn();

    const result = await service.run({
      key: 'mut-2',
      scope: 'forms.update',
      body: { name: 'same' },
      execute,
    });

    expect(result).toEqual(first);
    expect(execute).not.toHaveBeenCalled();
  });

  it('同键不同体返回 IDEMPOTENCY_CONFLICT（H10）', async () => {
    tx.idempotencyRecord.createMany.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: 'key' },
    });
    prisma.idempotencyRecord.findUnique.mockResolvedValue({
      key: 'mut-3',
      scope: 'publish',
      requestHash: 'other-hash',
      response: { id: 1 },
    });

    await expect(
      service.run({
        key: 'mut-3',
        scope: 'publish',
        body: { formId: 1 },
        execute: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('并发同键：唯一索引冲突后读取先到者结果', async () => {
    const winner = { id: 7, version: 3 };
    // 构造真实 hash：先算一次
    tx.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    await service.run({
      key: 'mut-4',
      scope: 'task.act',
      body: { taskId: 1, action: 'APPROVED' },
      execute: vi.fn().mockResolvedValue(winner),
    });
    const realHash = tx.idempotencyRecord.createMany.mock.calls[0][0].data
      .requestHash as string;

    tx.idempotencyRecord.createMany.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: 'IdempotencyRecord_key_key' },
    });
    prisma.idempotencyRecord.findUnique.mockResolvedValue({
      key: 'mut-4',
      scope: 'task.act',
      requestHash: realHash,
      response: winner,
    });

    const result = await service.run({
      key: 'mut-4',
      scope: 'task.act',
      body: { taskId: 1, action: 'APPROVED' },
      execute: vi.fn(),
    });

    expect(result).toEqual(winner);
  });

  it('并发冲突但先到者请求体不同时返回 IDEMPOTENCY_CONFLICT', async () => {
    tx.idempotencyRecord.createMany.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: 'IdempotencyRecord_key_key' },
    });
    prisma.idempotencyRecord.findUnique.mockResolvedValue({
      key: 'mut-5',
      requestHash: 'different-hash',
      response: {},
    });

    await expect(
      service.run({
        key: 'mut-5',
        scope: 'publish',
        body: { formId: 2 },
        execute: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('业务执行期间的 P2002 原样抛出', async () => {
    const error = { code: 'P2002', meta: { target: 'other_unique' } };

    await expect(
      service.run({
        key: 'mut-6',
        scope: 'publish',
        body: {},
        execute: vi.fn().mockRejectedValue(error),
      }),
    ).rejects.toBe(error);
    expect(prisma.idempotencyRecord.findUnique).not.toHaveBeenCalled();
  });

  it('P2002 但查不到先到者时原样抛出', async () => {
    const error = { code: 'P2002', meta: { target: 'key' } };
    tx.idempotencyRecord.createMany.mockRejectedValueOnce(error);
    prisma.idempotencyRecord.findUnique.mockResolvedValue(null);

    await expect(
      service.run({
        key: 'mut-7',
        scope: 'publish',
        body: {},
        execute: vi.fn(),
      }),
    ).rejects.toBe(error);
  });

  it('非 P2002 错误直接抛出', async () => {
    const error = new Error('boom');
    prisma.$transaction.mockRejectedValueOnce(error);

    await expect(
      service.run({
        key: 'mut-8',
        scope: 'publish',
        body: {},
        execute: vi.fn(),
      }),
    ).rejects.toBe(error);
  });

  it('先到者响应为空时返回 null', async () => {
    tx.idempotencyRecord.findUnique.mockResolvedValueOnce(null);
    await service.run({
      key: 'mut-9',
      scope: 'publish',
      body: { a: 1 },
      execute: vi.fn().mockResolvedValue({}),
    });
    const realHash = tx.idempotencyRecord.createMany.mock.calls[0][0].data
      .requestHash as string;

    tx.idempotencyRecord.createMany.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: 'key' },
    });
    prisma.idempotencyRecord.findUnique.mockResolvedValue({
      key: 'mut-9',
      scope: 'publish',
      requestHash: realHash,
      response: null,
    });

    const result = await service.run({
      key: 'mut-9',
      scope: 'publish',
      body: { a: 1 },
      execute: vi.fn(),
    });
    expect(result).toBeNull();
  });

  describe('findCompleted（RT-02 丢响应重试回放）', () => {
    const body = { formId: 1, fields: [], baseRevision: 1 };

    it('同键同体且已完成 → hit:true 并返回原 response', async () => {
      prisma.idempotencyRecord.findUnique.mockResolvedValue({
        key: 'mut-1',
        scope: 'forms.draft',
        requestHash: checksumOf(body),
        response: { id: 1, revision: 2 },
      });
      const result = await service.findCompleted('mut-1', 'forms.draft', body);
      expect(result).toEqual({ hit: true, response: { id: 1, revision: 2 } });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('无记录 / 作用域不同 / 未完成 → hit:false', async () => {
      prisma.idempotencyRecord.findUnique.mockResolvedValue(null);
      await expect(
        service.findCompleted('mut-x', 'forms.draft', body),
      ).resolves.toEqual({ hit: false });
      prisma.idempotencyRecord.findUnique.mockResolvedValue({
        key: 'mut-1',
        scope: 'forms.update',
        requestHash: checksumOf(body),
        response: { id: 1 },
      });
      await expect(
        service.findCompleted('mut-1', 'forms.draft', body),
      ).resolves.toEqual({ hit: false });
      prisma.idempotencyRecord.findUnique.mockResolvedValue({
        key: 'mut-1',
        scope: 'forms.draft',
        requestHash: checksumOf(body),
        response: null,
      });
      await expect(
        service.findCompleted('mut-1', 'forms.draft', body),
      ).resolves.toEqual({ hit: false });
    });

    it('同键不同体 → 抛 IDEMPOTENCY_CONFLICT', async () => {
      prisma.idempotencyRecord.findUnique.mockResolvedValue({
        key: 'mut-1',
        scope: 'forms.draft',
        requestHash: checksumOf({
          formId: 1,
          fields: [{ name: 'a' }],
          baseRevision: 1,
        }),
        response: { id: 1, revision: 2 },
      });
      await expect(
        service.findCompleted('mut-1', 'forms.draft', body),
      ).rejects.toMatchObject({
        code: 'IDEMPOTENCY_CONFLICT',
      });
    });
  });
});
