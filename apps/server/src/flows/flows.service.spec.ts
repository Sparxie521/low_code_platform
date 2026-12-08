import { AccountsService } from '../accounts/accounts.service';
import { ApiError } from '../common/api-error';
import { IdempotencyService } from '../common/idempotency.service';
import { LocksService } from '../locks/locks.service';
import { PrismaService } from '../prisma/prisma.service';
import { FlowsService } from './flows.service';

describe('FlowsService', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const prisma: any = {
    flowDefinition: { create: vi.fn() },
    flowVersion: { create: vi.fn() },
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
  let service: FlowsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FlowsService(
      prisma as unknown as PrismaService,
      locks as unknown as LocksService,
      idempotency as unknown as IdempotencyService,
      accounts as unknown as AccountsService,
    );
  });

  it('悬空连线被拒绝', async () => {
    await expect(
      service.create(undefined, {
        name: '流程',
        formRef: 1,
        dslJson: { nodes: [], edges: [{ from: 'start', to: 'ghost' }] },
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(prisma.flowDefinition.create).not.toHaveBeenCalled();
  });

  it('合法流程写入首个版本', async () => {
    prisma.flowDefinition.create.mockResolvedValue({ id: 3, version: 1 });
    prisma.flowVersion.create.mockResolvedValue({ id: 1 });
    const result = await service.create(undefined, {
      name: '流程',
      formRef: 1,
      dslJson: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'end', type: 'end' },
        ],
        edges: [{ from: 'start', to: 'end' }],
      },
    });
    expect(result).toMatchObject({ id: 3, revision: 1 });
  });
});
