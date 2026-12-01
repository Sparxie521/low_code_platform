import { describe, expect, it } from 'vitest';

import type { FormFieldSchema, FormRule } from '@lowcode/dsl-schema';

import { applyFieldStates, resolveFieldStates } from './rules';

const fields: FormFieldSchema[] = [
  { type: 'text', name: 'device', label: '设备名称', required: true },
  { type: 'number', name: 'days', label: '借用天数' },
  { type: 'textarea', name: 'reason', label: '延期理由' },
  { type: 'text', name: 'note', label: '备注' },
];

const rules: FormRule[] = [
  { when: 'days > 7', target: 'reason', effect: 'require' },
  { when: 'days > 7', target: 'note', effect: 'readonly' },
  { when: 'days > 30', target: 'note', effect: 'hide' },
];

describe('resolveFieldStates', () => {
  it('没有命中规则时用字段自身的 required', () => {
    const states = resolveFieldStates(fields, rules, { days: 3 });
    expect(states.device?.required).toBe(true);
    expect(states.reason?.required).toBe(false);
    expect(states.note?.visible).toBe(true);
    expect(states.note?.readonly).toBe(false);
  });

  it('days > 7 时延期理由变必填、备注变只读', () => {
    const states = resolveFieldStates(fields, rules, { days: 10 });
    expect(states.reason?.required).toBe(true);
    expect(states.note?.readonly).toBe(true);
    expect(states.note?.visible).toBe(true);
  });

  it('days > 30 时备注隐藏', () => {
    const states = resolveFieldStates(fields, rules, { days: 40 });
    expect(states.note?.visible).toBe(false);
  });

  it('字段值是字符串也能比较（表单输入常见）', () => {
    const states = resolveFieldStates(fields, rules, { days: '10' });
    expect(states.reason?.required).toBe(true);
  });

  it('表达式写错时当作不成立，不抛错', () => {
    const broken: FormRule[] = [{ when: 'days >', target: 'reason', effect: 'require' }];
    const states = resolveFieldStates(fields, broken, { days: 10 });
    expect(states.reason?.required).toBe(false);
  });

  it('目标字段不存在时跳过', () => {
    const dangling: FormRule[] = [{ when: 'days > 1', target: 'ghost', effect: 'require' }];
    expect(() => resolveFieldStates(fields, dangling, { days: 10 })).not.toThrow();
  });

  it('多个规则按顺序叠加：require 后可被 optional 抵消', () => {
    const stacked: FormRule[] = [
      { when: 'days > 7', target: 'reason', effect: 'require' },
      { when: 'days > 100', target: 'reason', effect: 'optional' },
    ];
    expect(resolveFieldStates(fields, stacked, { days: 10 }).reason?.required).toBe(true);
    expect(resolveFieldStates(fields, stacked, { days: 200 }).reason?.required).toBe(false);
  });
});

describe('applyFieldStates', () => {
  it('把运行时 required 写回字段，供校验使用', () => {
    const states = resolveFieldStates(fields, rules, { days: 10 });
    const effective = applyFieldStates(fields, states);
    expect(effective.find((field) => field.name === 'reason')?.required).toBe(true);
    expect(effective.find((field) => field.name === 'device')?.required).toBe(true);
  });
});
