import { EngineController } from './engine.controller';
import { EngineService } from './engine.service';

describe('EngineController', () => {
  it('兼容运行页审批动作，非法动作在写入前拒绝', async () => {
    const engine = { approveTask: vi.fn() };
    const controller = new EngineController(engine as unknown as EngineService);
    await controller.act(undefined, 54, { action: 'approve', actor: 'u-1001' });
    expect(engine.approveTask).toHaveBeenCalledWith(54, 'APPROVED', {
      actorId: 'u-1001',
      clientMutationId: undefined,
    });
    await expect(
      controller.act(undefined, 54, { action: 'invalid' }),
    ).rejects.toThrow('审批操作不合法');
    expect(engine.approveTask).toHaveBeenCalledTimes(1);
  });
  it('发起申请时把 x-user-id 作为操作人', async () => {
    const engine = {
      startProcess: vi.fn().mockResolvedValue({ id: 1 }),
    };
    const controller = new EngineController(engine as unknown as EngineService);
    await controller.start('u-1001', {
      flowDefId: 1,
      formData: {},
      clientMutationId: 'c1',
    });
    expect(engine.startProcess).toHaveBeenCalledWith(
      1,
      {},
      {
        clientMutationId: 'c1',
        actorId: 'u-1001',
        appKey: undefined,
      },
    );
  });
});
