import { CodegenController } from './codegen.controller';
import { CodegenService } from './codegen.service';

describe('CodegenController', () => {
  it('should be defined', () => {
    const controller = new CodegenController({
      generateProject: vi.fn(),
    } as unknown as CodegenService);
    expect(controller).toBeDefined();
  });
});
