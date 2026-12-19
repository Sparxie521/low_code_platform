import { FlowsController } from './flows.controller';
import { FlowsService } from './flows.service';

describe('FlowsController', () => {
  it('should be defined', () => {
    const controller = new FlowsController({
      findAll: vi.fn(),
    } as unknown as FlowsService);
    expect(controller).toBeDefined();
  });
});
