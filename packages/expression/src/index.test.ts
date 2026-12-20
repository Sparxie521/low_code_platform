import { describe, expect, it } from 'vitest';

import { evaluate, ExpressionError, safeEvaluate } from './index';

describe('evaluate：算术与优先级', () => {
  it('先乘除后加减', () => {
    expect(evaluate('1 + 2 * 3')).toBe(7);
    expect(evaluate('(1 + 2) * 3')).toBe(9);
    expect(evaluate('10 / 4')).toBe(2.5);
    expect(evaluate('10 % 3')).toBe(1);
  });

  it('支持一元负号和字符串拼接', () => {
    expect(evaluate('-3 + 4')).toBe(1);
    expect(evaluate('"a" + "b"')).toBe('ab');
  });
});

describe('evaluate：比较与逻辑', () => {
  const ctx = { days: 10, amount: 6000, name: '审批员甲' };

  it('数值比较', () => {
    expect(evaluate('days > 7', ctx)).toBe(true);
    expect(evaluate('days > 10', ctx)).toBe(false);
    expect(evaluate('days >= 10', ctx)).toBe(true);
    expect(evaluate('amount > 5000 && days <= 10', ctx)).toBe(true);
  });

  it('逻辑运算与取反', () => {
    expect(evaluate('!(days > 7)', ctx)).toBe(false);
    expect(evaluate('days > 7 || amount > 100', ctx)).toBe(true);
  });

  it('字符串相等与不等', () => {
    expect(evaluate('name == "审批员甲"', ctx)).toBe(true);
    expect(evaluate("name != '审批员乙'", ctx)).toBe(true);
  });

  it('数字和数字字符串宽松比较（表单输入常是字符串）', () => {
    expect(evaluate('value == 5', { value: '5' })).toBe(true);
  });
});

describe('evaluate：字段与函数', () => {
  it('未知字段求值为 undefined 而不是报错', () => {
    expect(evaluate('missing', {})).toBeUndefined();
    expect(evaluate('missing > 1', {})).toBe(false);
  });

  it('支持点路径', () => {
    expect(evaluate('applicant.age > 18', { applicant: { age: 20 } })).toBe(true);
  });

  it('dateDiff 返回相差天数', () => {
    expect(evaluate('dateDiff("2026-11-01", "2026-11-11")')).toBe(10);
  });

  it('len 支持字符串和数组；days 转数字', () => {
    expect(evaluate('len("abcd")')).toBe(4);
    expect(evaluate('len(list)', { list: [1, 2, 3] })).toBe(3);
    expect(evaluate('days("9") + 1')).toBe(10);
  });
});

describe('错误处理', () => {
  it('语法错误抛 ExpressionError', () => {
    expect(() => evaluate('days >')).toThrowError(ExpressionError);
    expect(() => evaluate('(1 + 2')).toThrowError(/括号没有闭合/);
    expect(() => evaluate('unknownFn(1)')).toThrowError(/未知函数/);
  });

  it('safeEvaluate 不抛错，返回兜底值', () => {
    expect(safeEvaluate('days >', {}, false)).toBe(false);
    expect(safeEvaluate('unknownFn(1)', {}, 'x')).toBe('x');
  });

  it('不会执行任意代码（没有 eval）', () => {
    expect(evaluate('constructor', {})).toBeUndefined();
    expect(safeEvaluate('process.exit(1)')).toBe(false);
  });
});
