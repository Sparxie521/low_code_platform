import { EngineController } from './engine.controller';
import { EngineService } from './engine.service';

describe('EngineController', () => {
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
