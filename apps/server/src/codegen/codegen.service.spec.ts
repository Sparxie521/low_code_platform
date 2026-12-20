import { PrismaService } from '../prisma/prisma.service';
import { CodegenService } from './codegen.service';

describe('CodegenService', () => {
  const inlineForm = {
    fields: [{ name: 'days', type: 'number', label: '天数', required: true }],
  };
  const inlineFlow = { nodes: [{ id: 't1', type: 'userTask' }], edges: [] };

  it('根据内联 DSL 生成可下载的 React 工程', async () => {
    const service = new CodegenService({} as PrismaService);
    const result = await service.generateProject({
      formDsl: inlineForm,
      flowDsl: inlineFlow,
    });
    expect(result.buffer.length).toBeGreaterThan(0);
    expect(result.summary.fieldCount).toBe(1);
    expect(result.filename).toMatch(/\.zip$/);
    expect(result.checksum).toHaveLength(64);
    // FT-04a：ZIP 二进制 SHA-256 为 64 位十六进制
    expect(result.zipSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('R26：导出工程保留联动规则（show/required），tsconfig 为 Prettier 格式', async () => {
    const service = new CodegenService({} as PrismaService);
    const result = await service.generateProject({
      formDsl: {
        fields: [
          { name: 'x', type: 'number', label: '数量' },
          {
            name: 'note',
            type: 'textarea',
            label: '说明',
            rules: [
              { triggerField: 'x', operator: '>', value: 10, action: 'show' },
              {
                triggerField: 'x',
                operator: '>',
                value: 10,
                action: 'required',
              },
            ],
          },
        ],
      },
      flowDsl: inlineFlow,
    });
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(result.buffer);
    const formPage = await zip.file('src/FormPage.tsx')!.async('string');
    expect(formPage).toContain('const evalRules = (');
    expect(formPage).toContain("action: 'show'");
    expect(formPage).toContain('required: evalRules(');
    expect(formPage).toContain('!evalRules(values,');
    const tsconfig = await zip.file('tsconfig.json')!.async('string');
    expect(tsconfig).toContain('"lib": ["ES2020", "DOM", "DOM.Iterable"]');
    const nodeTsconfig = await zip.file('tsconfig.node.json')!.async('string');
    expect(nodeTsconfig).toContain('"include": ["vite.config.ts"]');
  });

  it('RT-04：动态插件字段导出降级为只读展示 props.value（不绑定表单 name）', async () => {
    const service = new CodegenService({} as PrismaService);
    const result = await service.generateProject({
      formDsl: {
        fields: [
          {
            type: 'rating-proof',
            name: 'rating',
            label: '评分',
            props: { value: 4 },
          },
        ],
      },
      flowDsl: inlineFlow,
    });
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(result.buffer);
    const formPage = await zip.file('src/FormPage.tsx')!.async('string');
    expect(formPage).toContain('插件字段 rating-proof');
    expect(formPage).toContain("value={'4'}");
    expect(formPage).toContain('readOnly');
    expect(formPage).not.toContain('name="rating"');
  });

  it('缺少数据源时返回 VALIDATION_ERROR', async () => {
    const service = new CodegenService({} as PrismaService);
    await expect(service.generateProject({})).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('按 versionId 导出发布快照，版本不存在时报 404', async () => {
    const prisma = {
      publishedVersion: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const service = new CodegenService(prisma as unknown as PrismaService);

    await expect(
      service.generateProject({ versionId: 99 }),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('按 versionId 命中发布快照时生成工程', async () => {
    const prisma = {
      publishedVersion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 3,
          appKey: 'flow:6',
          formId: 5,
          flowId: 6,
          formVersion: 2,
          flowVersion: 4,
          formSnapshot: inlineForm,
          flowSnapshot: inlineFlow,
        }),
      },
    };
    const service = new CodegenService(prisma as unknown as PrismaService);

    const result = await service.generateProject({ versionId: 3 });
    expect(result.versionId).toBe(3);
    expect(result.formVersion).toBe(2);
    expect(result.flowVersion).toBe(4);
  });

  it('按 appKey 走当前发布指针，未发布时报 404', async () => {
    const prisma = {
      appPointer: { findUnique: vi.fn().mockResolvedValue(null) },
      publishedVersion: { findUnique: vi.fn() },
    };
    const service = new CodegenService(prisma as unknown as PrismaService);

    await expect(
      service.generateProject({ appKey: 'flow:6' }),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('按 formId + flowId 导出当前定义', async () => {
    const prisma = {
      formDefinition: {
        findUnique: vi.fn().mockResolvedValue({
          id: 5,
          name: '请假申请',
          version: 3,
          dslJson: inlineForm,
        }),
      },
      flowDefinition: {
        findUnique: vi.fn().mockResolvedValue({
          id: 6,
          version: 7,
          dslJson: inlineFlow,
        }),
      },
    };
    const service = new CodegenService(prisma as unknown as PrismaService);

    const result = await service.generateProject({ formId: 5, flowId: 6 });
    expect(result.formVersion).toBe(3);
    expect(result.flowVersion).toBe(7);
    expect(result.filename).toContain('请假申请');
  });

  it('formId + flowId 中表单不存在时报 404', async () => {
    const prisma = {
      formDefinition: { findUnique: vi.fn().mockResolvedValue(null) },
      flowDefinition: { findUnique: vi.fn().mockResolvedValue({ id: 6 }) },
    };
    const service = new CodegenService(prisma as unknown as PrismaService);

    await expect(
      service.generateProject({ formId: 5, flowId: 6 }),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });

  it('嵌套布局字段会递归计数', async () => {
    const service = new CodegenService({} as PrismaService);
    const result = await service.generateProject({
      formDsl: {
        fields: [
          {
            name: 'group',
            type: 'layout',
            children: [
              { name: 'a', type: 'text' },
              { name: 'b', type: 'number' },
            ],
          },
          { name: 'c', type: 'text' },
        ],
      },
      flowDsl: inlineFlow,
    });
    expect(result.summary.fieldCount).toBe(4);
  });
});
