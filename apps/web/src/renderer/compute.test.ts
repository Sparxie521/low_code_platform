import { describe, expect, it } from 'vitest';

import { computeValue } from './compute';

describe('computeValue（计算字段）', () => {
  it('总价 = 单价 × 数量', () => {
    expect(computeValue('price * qty', { price: 100, qty: 3 })).toBe(300);
  });

  it('借用天数 = 日期差 + 1（含首尾）', () => {
    const values = { period: { start: '2026-11-01', end: '2026-11-10' } };
    expect(computeValue('dateDiff(period.start, period.end) + 1', values)).toBe(10);
  });

  it('日期只填一头时算不出来，返回 undefined 而不是 NaN', () => {
    expect(
      computeValue('dateDiff(period.start, period.end) + 1', { period: { start: '2026-11-01' } }),
    ).toBeUndefined();
    expect(computeValue('dateDiff(period.start, period.end) + 1', { period: {} })).toBeUndefined();
  });

  it('没有表达式或表达式写错时返回 undefined，不抛错', () => {
    expect(computeValue(undefined, { a: 1 })).toBeUndefined();
    expect(computeValue('price *', { price: 1 })).toBeUndefined();
    expect(computeValue('unknownFn(1)', {})).toBeUndefined();
  });

  it('字符串结果原样返回', () => {
    expect(computeValue('device + "（借用）"', { device: '投影仪' })).toBe('投影仪（借用）');
  });
});
