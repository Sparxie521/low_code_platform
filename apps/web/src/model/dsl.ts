import {
  DSL_SCHEMA_VERSION,
  type FormFieldSchema,
  type FormRule,
  type FormSchema,
  type RuleEffect,
} from '@lowcode/dsl-schema';

import { FIELD_MATERIAL_MAP } from '../materials';
import type { FieldMaterial } from '../materials/types';

/** 设计器里的字段 = DSL 字段 + 一个本地 id（只在画布上用，不进 DSL） */
export interface DesignerField extends FormFieldSchema {
  id: string;
}

export type FormDetails = Pick<FormSchema, 'id' | 'name' | 'description'>;

export const DEFAULT_FORM_DETAILS: FormDetails = { id: 'draft-form', name: '未命名表单' };

export function formDetails({ id, name, description }: FormDetails): FormDetails {
  return { id, name, description };
}

let sequence = 0;

/** 只在浏览器里生成，不需要全局唯一；从 DSL 恢复时会重新编号 */
function nextFieldId(type: string): string {
  sequence += 1;
  return `${type}-${sequence}`;
}

/**
 * 往画布上加一个字段。
 * 同类型字段自动编号（text_1、text_2），避免 Form.Item 的 name 撞车导致填表时互相覆盖。
 */
export function createField(material: FieldMaterial, existing: DesignerField[]): DesignerField {
  const index = nextFieldNumber(material.name, existing);
  const { label, placeholder, options, required, min, max } = material.defaultProps;

  const props: Record<string, unknown> = {};
  if (options) props.options = options;
  if (min !== undefined) props.min = min;
  if (max !== undefined) props.max = max;

  return {
    id: nextFieldId(material.name),
    type: material.name,
    name: `${material.name}_${index}`,
    label: index === 1 ? label : `${label} ${index}`,
    required: required ?? false,
    placeholder,
    props: Object.keys(props).length > 0 ? props : undefined,
  };
}

function nextFieldNumber(prefix: string, fields: DesignerField[]): number {
  const names = new Set(fields.map(({ name }) => name));
  let index = 1;
  while (names.has(`${prefix}_${index}`)) index += 1;
  return index;
}

export function duplicateField(field: DesignerField, fields: DesignerField[]): DesignerField {
  const prefix = `${field.name}_copy`;
  return {
    ...field,
    id: nextFieldId(field.type),
    name: `${prefix}_${nextFieldNumber(prefix, fields)}`,
    label: `${field.label}（副本）`,
  };
}

/**
 * 画布字段 + 联动规则 -> DSL
 *
 * 注意：rules 必须一起带出来，否则预览/保存的 DSL 里没有联动规则，
 * 渲染器算出来的字段状态就永远是"默认值"（第 4 周踩过这个坑）。
 */
export function toFormSchema(
  fields: DesignerField[],
  rules: FormRule[] = [],
  details: FormDetails = DEFAULT_FORM_DETAILS,
): FormSchema {
  const schema: FormSchema = {
    schemaVersion: DSL_SCHEMA_VERSION,
    ...details,
    fields: fields.map(({ id: _id, ...field }) => field),
  };
  if (rules.length > 0) schema.rules = rules;
  return schema;
}

/** DSL -> 画布字段（用于刷新后恢复草稿） */
export function fromFormSchema(schema: FormSchema): DesignerField[] {
  return schema.fields.map((field) => ({ ...field, id: nextFieldId(field.type) }));
}

/** 运行时校验：本地存的东西可能是旧版本或被手改过 */
export function isFormSchema(value: unknown): value is FormSchema {
  return (
    isRecord(value) &&
    typeof value.schemaVersion === 'string' &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isOptionalString(value.description) &&
    Array.isArray(value.fields) &&
    value.fields.every(isField) &&
    (value.rules === undefined || (Array.isArray(value.rules) && value.rules.every(isRule)))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isField(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { props } = value;
  return (
    typeof value.type === 'string' &&
    typeof value.name === 'string' &&
    typeof value.label === 'string' &&
    (value.required === undefined || typeof value.required === 'boolean') &&
    isOptionalString(value.placeholder) &&
    isOptionalString(value.visibleWhen) &&
    isOptionalString(value.computed) &&
    (props === undefined ||
      (isRecord(props) &&
        (props.options === undefined ||
          (Array.isArray(props.options) &&
            props.options.every(
              (option: unknown) =>
                isRecord(option) &&
                typeof option.label === 'string' &&
                typeof option.value === 'string',
            )))))
  );
}

const RULE_EFFECTS: RuleEffect[] = ['show', 'hide', 'require', 'optional', 'readonly', 'editable'];

function isRule(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.target === 'string' &&
    typeof value.when === 'string' &&
    RULE_EFFECTS.some((effect) => effect === value.effect) &&
    isOptionalString(value.description)
  );
}

export function isFieldName(name: string): boolean {
  return (
    /^[A-Za-z_$][\w$]*$/.test(name) &&
    !Object.hasOwn(Object.prototype, name) &&
    name !== 'prototype'
  );
}

export function parseFormFile(text: string): FormSchema {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('文件不是有效的 JSON。');
  }
  if (!isFormSchema(value)) throw new Error('文件缺少有效的表单配置、字段或联动规则。');
  if (value.schemaVersion !== DSL_SCHEMA_VERSION) throw new Error('此 DSL 版本暂不支持。');

  const names = new Set<string>();
  for (const field of value.fields) {
    if (!Object.hasOwn(FIELD_MATERIAL_MAP, field.type)) throw new Error(`未知组件：${field.type}`);
    if (!isFieldName(field.name)) throw new Error(`无效的字段名：${field.name}`);
    if (names.has(field.name)) throw new Error(`重复的字段名：${field.name}`);
    names.add(field.name);
  }
  return value;
}
