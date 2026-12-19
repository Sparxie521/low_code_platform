import { FormsController } from './forms.controller';
import { FormsService } from './forms.service';

describe('FormsController', () => {
  it('findAll 透传服务结果', async () => {
    const controller = new FormsController({
      findAll: vi.fn().mockResolvedValue([]),
    } as unknown as FormsService);
    await expect(controller.findAll()).resolves.toEqual([]);
  });
});
