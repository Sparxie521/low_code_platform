import { ApiError } from './api-error';
import {
  assertFlowFieldReferences,
  assertPublishableFlowDsl,
  assertValidFlowDsl,
  assertValidFormDsl,
  checksumOf,
  validateFlowDsl,
  validateFlowFieldReferences,
  validateFlowForPublish,
  validateFormDsl,
} from './dsl-validator';
import { IdPipe } from './id.pipe';

describe('DSL 校验', () => {
  it('表单字段缺少 name/type 时给出行列与字段路径', () => {
    const result = validateFormDsl({ fields: [{ label: '姓名' }] });
    expect(result.valid).toBe(false);
    expect(result.errors[0].field).toBe('fields[0]');
    expect(result.errors[0].line).toBeGreaterThan(0);
  });

  it('字段名重复会被识别', () => {
    const result = validateFormDsl({
      fields: [
        { name: 'days', type: 'number' },
        { name: 'days', type: 'text' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'uniqueFieldName')).toBe(
      true,
    );
  });

  it('嵌套 children 中的重复字段名同样被识别', () => {
    const result = validateFormDsl({
      fields: [
        {
          name: 'group',
          type: 'layout',
          children: [{ name: 'group', type: 'text' }],
        },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'uniqueFieldName')).toBe(
      true,
    );
  });

  it('合法表单 DSL 通过校验', () => {
    const result = validateFormDsl({
      fields: [{ name: 'days', label: '天数', type: 'number', required: true }],
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('流程悬空连线会被拒绝', () => {
    const result = validateFlowDsl({
      nodes: [{ id: 'start', type: 'start' }],
      edges: [{ from: 'start', to: 'ghost' }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'danglingEdge')).toBe(true);
  });

  it('节点 id 重复会被识别', () => {
    const result = validateFlowDsl({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask' },
        { id: 't1', type: 'userTask' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 't1' },
        { from: 't1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'duplicateNodeId')).toBe(
      true,
    );
  });

  it('连线缺少端点会被拒绝', () => {
    const result = validateFlowDsl({
      nodes: [{ id: 'start', type: 'start' }],
      edges: [{ from: 'start' }],
    });
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.keyword === 'edgeEndpointRequired'),
    ).toBe(true);
  });

  it('同时支持 from/to 与 source/target 写法', () => {
    const result = validateFlowDsl({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { source: 'start', target: 't1' },
        { from: 't1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(true);
  });

  it('发布前发现排他网关缺少默认出口', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'g1', type: 'exclusiveGateway' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 'g1' },
        { from: 'g1', to: 'end', condition: 'days > 3' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'gatewayNoDefault')).toBe(
      true,
    );
  });

  it('发布前发现排他网关没有任何出口', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'g1', type: 'exclusiveGateway' },
        { id: 'end', type: 'end' },
      ],
      edges: [{ from: 'start', to: 'g1' }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'gatewayNoOutlet')).toBe(
      true,
    );
  });

  it('发布前发现会签节点未配置会签人', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'c1', type: 'countersign' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 'c1' },
        { from: 'c1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.keyword === 'countersignAssigneesRequired'),
    ).toBe(true);
  });

  it('发布前发现审批节点未配置审批人', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 't1' },
        { from: 't1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'assigneeRequired')).toBe(
      true,
    );
  });

  it('发布前发现缺少 start 出口与 end 入口', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask', assignees: ['u-1001'] },
        { id: 'end', type: 'end' },
      ],
      edges: [{ from: 'start', to: 't1' }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'noEndEdge')).toBe(true);
  });

  it('合法流程通过发布检查', () => {
    const result = validateFlowForPublish({
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask', assignees: ['u-1001'] },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 't1' },
        { from: 't1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(true);
  });
});

describe('跨 DSL 字段引用校验（H01）', () => {
  const formDsl = {
    fields: [
      { name: 'days', type: 'number' },
      {
        name: 'group',
        type: 'layout',
        children: [{ name: 'detail', type: 'textarea' }],
      },
    ],
  };
  const flowWith = (patch: Record<string, unknown>) => ({
    nodes: [
      { id: 'start', type: 'start' },
      { id: 't1', type: 'userTask', assignees: ['u-1001'], ...patch },
      { id: 'end', type: 'end' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 'end' },
    ],
  });

  it('引用已存在字段（含嵌套 children）时通过', () => {
    const result = validateFlowFieldReferences(
      formDsl,
      flowWith({ visibleWhen: 'days > 3' }),
    );
    expect(result.valid).toBe(true);
  });

  it('连线条件引用不存在字段时报 unknownFieldReference', () => {
    const result = validateFlowFieldReferences(formDsl, {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 't1', type: 'userTask', assignees: ['u-1001'] },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 't1', condition: 'ghost > 1' },
        { from: 't1', to: 'end' },
      ],
    });
    expect(result.valid).toBe(false);
    const err = result.errors[0];
    expect(err.keyword).toBe('unknownFieldReference');
    expect(err.field).toBe('edges[0].condition');
    expect(err.reason).toContain('ghost');
    expect(typeof err.line).toBe('number');
    expect(err.suggestion).toContain('可选字段');
  });

  it('节点 visibleWhen 引用不存在字段会被识别', () => {
    const result = validateFlowFieldReferences(
      formDsl,
      flowWith({ visibleWhen: 'missing === 1' }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors[0].field).toBe('nodes[1].visibleWhen');
  });

  it('节点字段权限声明的字段不存在会被识别', () => {
    const result = validateFlowFieldReferences(
      formDsl,
      flowWith({ fieldPermissions: [{ field: 'ghostField', readonly: true }] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors[0].field).toBe('nodes[1].fieldPermissions[0].field');
    expect(result.errors[0].reason).toContain('节点字段权限');
  });

  it('字符串字面量与注释里的词不误报', () => {
    const result = validateFlowFieldReferences(
      formDsl,
      flowWith({
        visibleWhen: 'days > 1 && detail !== "ghostText" // phantomNote',
      }),
    );
    expect(result.valid).toBe(true);
  });

  it('内置函数与常量不当作字段', () => {
    const result = validateFlowFieldReferences(
      formDsl,
      flowWith({ visibleWhen: 'Math.max(days, 1) > 2 && len(detail) > 0' }),
    );
    expect(result.valid).toBe(true);
  });

  it('表单没有任何字段时给出先定义字段的建议', () => {
    const result = validateFlowFieldReferences(
      { fields: [] },
      flowWith({ visibleWhen: 'ghost > 1' }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors[0].suggestion).toBe('请先在表单中定义该字段');
  });

  it('assertFlowFieldReferences 不通过时抛 VALIDATION_ERROR', () => {
    expect(() =>
      assertFlowFieldReferences(
        formDsl,
        flowWith({ visibleWhen: 'ghost > 1' }),
      ),
    ).toThrow(ApiError);
    try {
      assertFlowFieldReferences(
        formDsl,
        flowWith({ visibleWhen: 'ghost > 1' }),
      );
    } catch (error) {
      expect((error as ApiError).code).toBe('VALIDATION_ERROR');
    }
  });

  it('assertFlowFieldReferences 通过时不抛错', () => {
    expect(() =>
      assertFlowFieldReferences(formDsl, flowWith({ visibleWhen: 'days > 1' })),
    ).not.toThrow();
  });
});

it.each([
  [
    { id: 'orphan', type: 'userTask', assignees: ['u-1001'] },
    [],
    'unreachableNode',
  ],
  [
    { id: 'dead', type: 'userTask', assignees: ['u-1001'] },
    [{ from: 'start', to: 'dead' }],
    'noPathToEnd',
  ],
] as const)('禁止发布孤立或不能到达结束的节点', (node, extraEdges, keyword) => {
  const flow = {
    nodes: [{ id: 'start', type: 'start' }, { id: 'end', type: 'end' }, node],
    edges: [{ from: 'start', to: 'end' }, ...extraEdges],
  };
  expect(validateFlowForPublish(flow).errors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ keyword, field: 'nodes[2]' }),
    ]),
  );
  expect(() => assertPublishableFlowDsl(flow)).toThrow(ApiError);
});

describe('DSL 断言函数', () => {
  it('assertValidFormDsl 对非法表单抛 VALIDATION_ERROR', () => {
    expect(() => assertValidFormDsl({ fields: [{ label: 'x' }] })).toThrow(
      ApiError,
    );
  });

  it('assertValidFormDsl 对合法表单不抛错', () => {
    expect(() =>
      assertValidFormDsl({ fields: [{ name: 'a', type: 'text' }] }),
    ).not.toThrow();
  });

  it('assertValidFlowDsl 对悬空连线抛 VALIDATION_ERROR', () => {
    try {
      assertValidFlowDsl({
        nodes: [{ id: 'start', type: 'start' }],
        edges: [{ from: 'start', to: 'ghost' }],
      });
      throw new Error('应当抛错');
    } catch (error) {
      expect((error as ApiError).code).toBe('VALIDATION_ERROR');
    }
  });

  it('assertPublishableFlowDsl 对缺审批人的流程抛 INVALID_DSL', () => {
    try {
      assertPublishableFlowDsl({
        nodes: [
          { id: 'start', type: 'start' },
          { id: 't1', type: 'userTask' },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { from: 'start', to: 't1' },
          { from: 't1', to: 'end' },
        ],
      });
      throw new Error('应当抛错');
    } catch (error) {
      expect((error as ApiError).code).toBe('INVALID_DSL');
    }
  });
});

describe('checksumOf', () => {
  it('相同内容得到相同摘要', () => {
    expect(checksumOf({ a: 1, b: 2 })).toBe(checksumOf({ a: 1, b: 2 }));
  });

  it('键顺序不同但内容相同，摘要一致', () => {
    expect(checksumOf({ a: 1, b: 2 })).toBe(checksumOf({ b: 2, a: 1 }));
  });

  it('内容不同摘要不同，且为 64 位十六进制', () => {
    const first = checksumOf({ a: 1 });
    const second = checksumOf({ a: 2 });
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('IdPipe', () => {
  const pipe = new IdPipe();

  it('非数字返回 VALIDATION_ERROR', () => {
    expect(() => pipe.transform('nope', { type: 'param', data: 'id' })).toThrow(
      ApiError,
    );
    try {
      pipe.transform('nope', { type: 'param', data: 'id' });
    } catch (error) {
      expect((error as ApiError).code).toBe('VALIDATION_ERROR');
    }
  });

  it('0 与负数同样被拒绝', () => {
    expect(() => pipe.transform('0', { type: 'param', data: 'id' })).toThrow(
      ApiError,
    );
    expect(() => pipe.transform('-3', { type: 'param', data: 'id' })).toThrow(
      ApiError,
    );
  });

  it('合法数字转为 number', () => {
    expect(pipe.transform('12', { type: 'param', data: 'id' })).toBe(12);
  });
});
