import { PrismaService } from '../prisma/prisma.service';
import { CodegenService } from './codegen.service';

describe('CodegenService', () => {
  it('根据内联 DSL 生成可下载的 React 工程', async () => {
    const service = new CodegenService({} as PrismaService);
    const result = await service.generateProject({
      formDsl: {
        fields: [
          { name: 'days', type: 'number', label: '天数', required: true },
        ],
      },
      flowDsl: { nodes: [{ id: 't1', type: 'userTask' }], edges: [] },
    });
    expect(result.buffer.length).toBeGreaterThan(0);
    expect(result.summary.fieldCount).toBe(1);
    expect(result.filename).toMatch(/\.zip$/);
    expect(result.checksum).toHaveLength(64);
  });
});
