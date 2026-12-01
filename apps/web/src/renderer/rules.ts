import type { FormFieldSchema, FormRule } from '@lowcode/dsl-schema';

import { safeEvaluate } from '@lowcode/expression';

export interface FieldState {
  visible: boolean;
  required: boolean;
  readonly: boolean;
}

/**
 * 把 DSL 里的 rules 解析成每个字段的运行时状态（纯函数，方便单测）。
 *
 * - 规则按顺序叠加，后面的覆盖前面的
 * - `when` 求值失败当作不成立，不抛错（表达式写错不能把整页炸掉）
 * - 目标字段不存在就跳过，不报错
 */
export function resolveFieldStates(
  fields: FormFieldSchema[],
  rules: FormRule[] = [],
  values: Record<string, unknown> = {},
): Record<string, FieldState> {
  const states: Record<string, FieldState> = {};
  for (const field of fields) {
    states[field.name] = {
      visible: true,
      required: field.required === true,
      readonly: false,
    };
  }

  for (const rule of rules) {
    const state = states[rule.target];
    if (!state) continue;
    if (!safeEvaluate(rule.when, values, false)) continue;

    switch (rule.effect) {
      case 'hide':
        state.visible = false;
        break;
      case 'show':
        state.visible = true;
        break;
      case 'require':
        state.required = true;
        break;
      case 'optional':
        state.required = false;
        break;
      case 'readonly':
        state.readonly = true;
        break;
      case 'editable':
        state.readonly = false;
        break;
      default:
        break;
    }
  }

  return states;
}

/** 把运行时状态写回字段（校验时要用 effective 的 required） */
export function applyFieldStates(
  fields: FormFieldSchema[],
  states: Record<string, FieldState>,
): FormFieldSchema[] {
  return fields.map((field) => {
    const state = states[field.name];
    return state ? { ...field, required: state.required } : field;
  });
}
