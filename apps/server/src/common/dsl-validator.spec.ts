import { ApiError } from './api-error';
import {
  validateFlowDsl,
  validateFormDsl,
  validateFlowForPublish,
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

  it('流程悬空连线会被拒绝', () => {
    const result = validateFlowDsl({
      nodes: [{ id: 'start', type: 'start' }],
      edges: [{ from: 'start', to: 'ghost' }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === 'danglingEdge')).toBe(true);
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
});

describe('IdPipe', () => {
  const pipe = new IdPipe();

  it('非数字返回 VALIDATION_FAILED', () => {
    expect(() => pipe.transform('nope', { type: 'param', data: 'id' })).toThrow(
      ApiError,
    );
    try {
      pipe.transform('nope', { type: 'param', data: 'id' });
    } catch (error) {
      expect((error as ApiError).code).toBe('VALIDATION_FAILED');
    }
  });

  it('合法数字转为 number', () => {
    expect(pipe.transform('12', { type: 'param', data: 'id' })).toBe(12);
  });
});
