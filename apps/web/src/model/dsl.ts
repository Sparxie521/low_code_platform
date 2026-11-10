import {
  DSL_SCHEMA_VERSION,
  type FormFieldSchema,
  type FormRule,
  type FormSchema,
} from '@lowcode/dsl-schema';

import type { FieldMaterial } from '../materials/types';

/** 设计器里的字段 = DSL 字段 + 一个本地 id（只在画布上用，不进 DSL） */
export interface DesignerField extends FormFieldSchema {
  id: string;
}

export const DRAFT_FORM_ID = 'draft-form';
export const DRAFT_FORM_NAME = '未命名表单';

let sequence = 0;

/** 只在浏览器里生成，不需要全局唯一；从 DSL 恢复时会重新编号 */
export function nextFieldId(type: string): string {
  sequence += 1;
  return `${type}-${sequence}`;
}

/**
 * 往画布上加一个字段。
 * 同类型字段自动编号（text_1、text_2），避免 Form.Item 的 name 撞车导致填表时互相覆盖。
 */
export function createField(material: FieldMaterial, existing: DesignerField[]): DesignerField {
  const sameType = existing.filter((field) => field.type === material.name).length;
  const index = sameType + 1;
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

/**
 * 画布字段 + 联动规则 -> DSL
 *
 * 注意：rules 必须一起带出来，否则预览/保存的 DSL 里没有联动规则，
 * 渲染器算出来的字段状态就永远是"默认值"（第 4 周踩过这个坑）。
 */
export function toFormSchema(fields: DesignerField[], rules: FormRule[] = []): FormSchema {
  const schema: FormSchema = {
    schemaVersion: DSL_SCHEMA_VERSION,
    id: DRAFT_FORM_ID,
    name: DRAFT_FORM_NAME,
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
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<FormSchema>;
  if (typeof candidate.schemaVersion !== 'string') return false;
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') return false;
  if (!Array.isArray(candidate.fields)) return false;

  return candidate.fields.every((field) => {
    const item = field as Partial<FormFieldSchema>;
    return (
      typeof item.type === 'string' &&
      typeof item.name === 'string' &&
      typeof item.label === 'string'
    );
  });
}
