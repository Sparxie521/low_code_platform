import {
  DSL_SCHEMA_VERSION,
  type FormFieldSchema,
  type FormRule,
  type FormSchema,
} from '@lowcode/dsl-schema';
import type { FieldRule, MaterialNode } from '@lowcode/form-designer/types/designer';

/** 模板 DSL（旧版字段类型） → 新表单设计器物料类型 */
const TEMPLATE_TO_MATERIAL: Record<string, string> = {
  text: 'input',
  computed: 'number',
};

/** 新表单设计器物料类型 → 模板 DSL 字段类型 */
const MATERIAL_TO_TEMPLATE: Record<string, string> = {
  input: 'text',
};

/** 设计器字段级联动规则 → 模板 DSL 的 FormRule（仅支持可逆的简单比较） */
function ruleActionToEffect(action: FieldRule['action']): FormRule['effect'] | null {
  if (action === 'required') return 'require';
  if (action === 'show' || action === 'hide' || action === 'readonly') return action;
  return null;
}

const EFFECT_TO_ACTION: Record<string, FieldRule['action'] | undefined> = {
  require: 'required',
  show: 'show',
  hide: 'hide',
  readonly: 'readonly',
};

function flattenNodes(nodes: MaterialNode[]): MaterialNode[] {
  const result: MaterialNode[] = [];
  for (const node of nodes) {
    result.push(node);
    if (node.children && node.children.length > 0) result.push(...flattenNodes(node.children));
  }
  return result;
}

/** 当前画布 → FormSchema（供模板库「把当前画布存为模板」） */
export function materialNodesToSchema(nodes: MaterialNode[]): FormSchema {
  const flat = flattenNodes(nodes);
  const fields: FormFieldSchema[] = flat.map((node) => {
    const props: Record<string, unknown> = { ...(node.props ?? {}) };
    const field: FormFieldSchema = {
      type: MATERIAL_TO_TEMPLATE[node.type] ?? node.type,
      name: node.name,
      label: node.label,
      ...(node.required !== undefined ? { required: node.required } : {}),
      ...(typeof props.placeholder === 'string' ? { placeholder: props.placeholder } : {}),
      ...(node.visibleWhen ? { visibleWhen: node.visibleWhen } : {}),
      ...(node.computed ? { computed: node.computed } : {}),
      ...(Object.keys(props).length > 0 ? { props } : {}),
    };
    return field;
  });
  const rules: FormRule[] = [];
  for (const node of flat) {
    for (const rule of node.rules ?? []) {
      const effect = ruleActionToEffect(rule.action);
      if (!effect || !rule.triggerField) continue;
      const literal =
        typeof rule.value === 'string' ? JSON.stringify(rule.value) : String(rule.value);
      rules.push({
        when: `${rule.triggerField} ${rule.operator} ${literal}`,
        target: node.name,
        effect,
      });
    }
  }
  return {
    schemaVersion: DSL_SCHEMA_VERSION,
    id: 'workspace-current-form',
    name: '当前画布',
    fields,
    ...(rules.length > 0 ? { rules } : {}),
  };
}

function parseWhen(when: string): {
  triggerField: string;
  operator: FieldRule['operator'];
  value: string | number | boolean;
} | null {
  const match = /^\s*([A-Za-z_$][\w$]*)\s*(>=|<=|==|!=|>|<)\s*(.+?)\s*$/.exec(when);
  if (!match) return null;
  const raw = match[3]!;
  let value: string | number | boolean = raw;
  if (/^-?\d+(\.\d+)?$/.test(raw)) value = Number(raw);
  else if (raw === 'true') value = true;
  else if (raw === 'false') value = false;
  else if (/^(['"]).*\1$/.test(raw)) value = raw.slice(1, -1);
  return { triggerField: match[1]!, operator: match[2] as FieldRule['operator'], value };
}

/** 模板 DSL（内置三模板 / 自定义模板） → 新表单设计器 MaterialNode[] */
export function schemaToMaterialNodes(schema: FormSchema): MaterialNode[] {
  const rulesByTarget = new Map<string, FieldRule[]>();
  for (const rule of schema.rules ?? []) {
    const action = EFFECT_TO_ACTION[rule.effect];
    const parsed = parseWhen(rule.when);
    if (!action || !parsed) continue;
    const list = rulesByTarget.get(rule.target) ?? [];
    list.push({ ...parsed, action });
    rulesByTarget.set(rule.target, list);
  }
  const stamp = Date.now().toString(36);
  return schema.fields.map((field, index) => {
    const sourceType = String(field.type ?? 'text');
    const type = sourceType === 'text' ? 'input' : (TEMPLATE_TO_MATERIAL[sourceType] ?? sourceType);
    const props: Record<string, unknown> = { ...(field.props ?? {}) };
    if (field.placeholder) props.placeholder = field.placeholder;
    if (sourceType === 'computed') props.readOnly = true;
    const node: MaterialNode = {
      id: `tpl_${type}_${index}_${stamp}`,
      type,
      name: field.name,
      label: field.label,
      props: props as unknown as MaterialNode['props'],
    };
    if (field.required !== undefined) node.required = field.required;
    if (field.visibleWhen) node.visibleWhen = field.visibleWhen;
    if (field.computed) node.computed = field.computed;
    const numericKeys = ['min', 'max', 'minLength', 'maxLength'] as const;
    for (const key of numericKeys) {
      if (typeof props[key] === 'number') node[key] = props[key] as number;
    }
    if (typeof props.placeholder === 'string') node.props.placeholder = props.placeholder;
    const rules = rulesByTarget.get(field.name);
    if (rules && rules.length > 0) node.rules = rules;
    return node;
  });
}
