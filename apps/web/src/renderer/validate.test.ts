import { describe, expect, it } from 'vitest';

import { isEmptyValue, validateValues } from './validate';

const fields = [
  { type: 'text', name: 'device', label: '设备名称', required: true },
  { type: 'number', name: 'value', label: '设备价值(元)', props: { min: 0, max: 1000 } },
  { type: 'dateRange', name: 'period', label: '借用时间' },
  { type: 'textarea', name: 'reason', label: '借用事由' },
];

describe('isEmptyValue', () => {
  it('把空串、null、空数组、两头都空的日期范围都当空', () => {
    expect(isEmptyValue('')).toBe(true);
    expect(isEmptyValue(null)).toBe(true);
    expect(isEmptyValue(undefined)).toBe(true);
    expect(isEmptyValue([])).toBe(true);
    expect(isEmptyValue({ start: '', end: '' })).toBe(true);
    expect(isEmptyValue(0)).toBe(false);
    expect(isEmptyValue(false)).toBe(false);
    expect(isEmptyValue({ start: '2026-11-01' })).toBe(false);
  });
});

describe('validateValues', () => {
  it('必填为空时给出可读的错误', () => {
    const result = validateValues(fields, {});
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.field).toBe('device');
    expect(result.errors[0]?.message).toBe('请填写设备名称');
  });

  it('必填填了、可选项空着就通过', () => {
    const result = validateValues(fields, { device: '投影仪' });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('数字小于 min 会被拦住', () => {
    const result = validateValues(fields, { device: 'x', value: -1 });
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toBe('设备价值(元)不能小于 0');
  });

  it('数字大于 max 会被拦住', () => {
    const result = validateValues(fields, { device: 'x', value: 2000 });
    expect(result.errors[0]?.message).toBe('设备价值(元)不能大于 1000');
  });

  it('数字字段传了字符串，报“必须是数字”', () => {
    const result = validateValues(fields, { device: 'x', value: '100' });
    expect(result.errors[0]?.message).toBe('设备价值(元)必须是数字');
  });

  it('日期范围只填一头：提示补齐', () => {
    const result = validateValues(fields, { device: 'x', period: { start: '2026-11-01' } });
    expect(result.errors[0]?.message).toBe('请把借用时间的开始和结束都填上');
  });

  it('日期范围结束早于开始：拦住', () => {
    const result = validateValues(fields, {
      device: 'x',
      period: { start: '2026-11-10', end: '2026-11-01' },
    });
    expect(result.errors[0]?.message).toBe('借用时间的结束日期不能早于开始日期');
  });

  it('日期范围正常填写：通过', () => {
    const result = validateValues(fields, {
      device: 'x',
      period: { start: '2026-11-01', end: '2026-11-10' },
    });
    expect(result.valid).toBe(true);
  });

  it('多个字段同时出错会全部列出来', () => {
    const result = validateValues(fields, { value: 5000, period: { start: '2026-11-10' } });
    expect(result.errors.map((error) => error.field)).toEqual(['device', 'value', 'period']);
  });
});
