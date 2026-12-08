import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../common/api-error';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';
import { FormsService } from './forms.service';

describe('FormsService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const prisma: any = {
    formDefinition: { create: vi.fn() },
    formVersion: { create: vi.fn() },
  };
  const locks = { assertHeld: vi.fn() };
  const idempotency = {
    run: vi.fn((options: { execute: (tx: unknown) => Promise<unknown> }) =>
      options.execute(prisma),
    ),
  };
  const accounts = {
    requireUser: vi
      .fn()
      .mockResolvedValue({ id: 2, username: 'u-1001', role: 'approver' }),
  };
  let service: FormsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FormsService(
      prisma as unknown as PrismaService,
      locks as unknown as LocksService,
      idempotency as unknown as IdempotencyService,
      accounts as unknown as AccountsService,
    );
  });

  it('非法 DSL 被拒绝，且不会写库', async () => {
    await expect(
      service.create(undefined, { name: '测试', dslJson: { wrong: true } }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(prisma.formDefinition.create).not.toHaveBeenCalled();
  });

  it('合法 DSL 创建表单并写入首个版本', async () => {
    prisma.formDefinition.create.mockResolvedValue({ id: 9, version: 1 });
    prisma.formVersion.create.mockResolvedValue({ id: 1 });
    const result = await service.create(undefined, {
      name: '测试',
      dslJson: { fields: [{ name: 'days', type: 'number', label: '天数' }] },
    });
    expect(result).toMatchObject({ id: 9, revision: 1 });
    expect(prisma.formVersion.create).toHaveBeenCalledTimes(1);
  });

  it('持锁保存时校验锁标识', async () => {
    locks.assertHeld.mockResolvedValue(undefined);
    prisma.formDefinition.findUnique = vi
      .fn()
      .mockResolvedValue({ id: 1, version: 1, createdBy: 'u-1001' });
    prisma.formDefinition.update = vi
      .fn()
      .mockResolvedValue({ id: 1, version: 2 });
    prisma.formVersion.upsert = vi.fn().mockResolvedValue({});
    await service.update(undefined, 1, {
      dslJson: { fields: [] },
      lockToken: 't-1',
    });
    expect(locks.assertHeld).toHaveBeenCalledWith('form', 1, 'u-1001', 't-1');
  });

  it('草稿保存未带 formId 会被拒绝，不再猜测最近编辑的表单', async () => {
    await expect(
      service.saveDraft(undefined, { fields: [], timestamp: 1 }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('草稿内容未变化时不增加 revision', async () => {
    prisma.formDefinition.findUnique = vi.fn().mockResolvedValue({
      id: 27,
      version: 5,
      dslJson: { fields: [{ name: 'a', type: 'text' }] },
      createdBy: 'u-1001',
    });
    const result = await service.saveDraft(undefined, {
      formId: 27,
      fields: [{ name: 'a', type: 'text' }],
      timestamp: 1,
    });
    expect(result).toMatchObject({ id: 27, revision: 5, changed: false });
  });
});
