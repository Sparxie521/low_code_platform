import { describe, expect, it } from 'vitest';

import { dateMaterial } from '../materials/fields/date';
import { numberMaterial } from '../materials/fields/number';
import { selectMaterial } from '../materials/fields/select';
import { textMaterial } from '../materials/fields/text';
import type { FieldMaterial } from '../materials/types';
import { createField, fromFormSchema, isFormSchema, toFormSchema, type DesignerField } from './dsl';

function add(material: FieldMaterial, existing: DesignerField[]): DesignerField {
  const field = createField(material, existing);
  return field;
}

describe('createField', () => {
  it('同类型字段自动编号，避免 name 撞车', () => {
    let fields: DesignerField[] = [];
    fields = [add(textMaterial, fields)];
    fields = [...fields, add(textMaterial, fields)];
    fields = [...fields, add(numberMaterial, fields)];

    expect(fields.map((field) => field.name)).toEqual(['text_1', 'text_2', 'number_1']);
    expect(fields.map((field) => field.label)).toEqual(['单行文本', '单行文本 2', '数字']);
  });

  it('把默认属性带到字段上（下拉的 options 进 props）', () => {
    const field = add(selectMaterial, []);
    expect(field.props).toEqual({ options: selectMaterial.defaultProps.options });
    expect(field.required).toBe(false);
  });

  it('日期字段不带 placeholder', () => {
    const field = add(dateMaterial, []);
    expect(field.placeholder).toBeUndefined();
    expect(field.type).toBe('date');
  });
});

describe('toFormSchema / fromFormSchema', () => {
  it('转成 DSL 时去掉本地 id，保留顺序', () => {
    const fields = [add(textMaterial, []), add(selectMaterial, [])];
    const schema = toFormSchema(fields);

    expect(schema.fields).toHaveLength(2);
    expect(schema.fields[0]).not.toHaveProperty('id');
    expect(schema.fields.map((field) => field.type)).toEqual(['text', 'select']);
    expect(isFormSchema(schema)).toBe(true);
  });

  it('从 DSL 还原后 id 重新生成，顺序不变', () => {
    const schema = toFormSchema([add(textMaterial, []), add(numberMaterial, [])]);
    const restored = fromFormSchema(schema);

    expect(restored.map((field) => field.type)).toEqual(schema.fields.map((f) => f.type));
    expect(restored.every((field) => field.id.length > 0)).toBe(true);
    expect(new Set(restored.map((field) => field.id)).size).toBe(restored.length);
  });

  it('联动规则要一起带进 DSL（否则预览里联动不生效）', () => {
    const fields = [add(textMaterial, [])];
    const rules = [{ when: 'text_1 != ""', target: 'text_1', effect: 'require' as const }];

    const withRules = toFormSchema(fields, rules);
    expect(withRules.rules).toEqual(rules);
    expect(isFormSchema(withRules)).toBe(true);

    // 没有规则时不要塞一个空数组进 DSL
    expect(toFormSchema(fields).rules).toBeUndefined();
  });
});

describe('isFormSchema', () => {
  it('拒绝明显不是表单的数据', () => {
    expect(isFormSchema(null)).toBe(false);
    expect(isFormSchema('{"fields":[]}')).toBe(false);
    expect(isFormSchema({ schemaVersion: 'v1', id: 'a', name: 'b' })).toBe(false);
    expect(
      isFormSchema({ schemaVersion: 'v1', id: 'a', name: 'b', fields: [{ type: 'text' }] }),
    ).toBe(false);
  });

  it('接受空字段列表', () => {
    expect(isFormSchema({ schemaVersion: 'v1', id: 'a', name: 'b', fields: [] })).toBe(true);
  });
});
