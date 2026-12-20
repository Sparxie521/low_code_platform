import { useMemo, useSyncExternalStore } from 'react';
import { Card, Modal, Space, Typography } from 'antd';
import {
  DSL_SCHEMA_VERSION,
  type FormFieldSchema,
  type FormRule,
  type FormSchema,
} from '@lowcode/dsl-schema';
import { store as formDesignerStore } from '@lowcode/form-designer/store';
import { loadFields } from '@lowcode/form-designer/store/designerSlice';
import type { FieldRule, MaterialNode } from '@lowcode/form-designer/types/designer';

import { TemplatesPage } from './TemplatesPage';

const { Paragraph, Text } = Typography;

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

/**
 * R17：模板与帮助页签。
 * - 模板库：三个内置模板 + 自定义模板（复制/改名/删除/把当前画布存为模板）
 * - 「使用」把模板字段（含字段联动规则）填进表单设计器画布，并切回「表单设计器」页签
 * - 新手引导（5 步）与「帮助」按钮共用同一个弹窗（见 HelpGuideModal）
 */
export function TemplatesHelpTab({ onTemplateUsed }: { onTemplateUsed?: () => void }) {
  const nodes = useSyncExternalStore(
    formDesignerStore.subscribe,
    () => formDesignerStore.getState().designer.fields,
    () => [] as MaterialNode[],
  );
  const currentSchema = useMemo(() => materialNodesToSchema(nodes), [nodes]);

  const handleUse = (schema: FormSchema) => {
    formDesignerStore.dispatch(loadFields(schemaToMaterialNodes(schema)));
    onTemplateUsed?.();
  };

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '12px 16px' }}>
      <TemplatesPage currentSchema={currentSchema} onUse={handleUse} />
    </div>
  );
}

const GUIDE_STEPS: { title: string; body: string }[] = [
  {
    title: '1. 选模板（可选）',
    body: '打开「模板与帮助」页签，有请假、费用报销、设备借用三个内置模板；点「使用」把字段（含联动规则）装进画布。也可「复制为自定义」后改名、改说明，或「把当前画布存为模板」保存自己的模板。',
  },
  {
    title: '2. 在「表单设计器」里调整',
    body: '左侧拖组件进画布，选中字段后在右侧改标题、必填、选项、计算表达式与联动规则；Ctrl+Z / Ctrl+Y 撤销重做；工具栏「源码」可直接改 DSL，「预览」验证显隐与校验。',
  },
  {
    title: '3. 配流程并发布',
    body: '打开「流程设计器」页签：用画布上的字段配置审批节点、排他网关条件（如 days > 7）与会签；保存并通过「发布」生成发布快照（填报与导出都用发布快照，不用草稿）。',
  },
  {
    title: '4. 申请与审批',
    body: '「申请与审批」页签：选身份「同部门同事（u-4001）」→「发起申请」选流程并填表；再切回审批人（u-1001 张馨悦）在「待办」里同意 / 驳回 / 弃权 / 转交；「已办」可回看意见，「待办事项」页签只看真实 MySQL 待办。',
  },
  {
    title: '5. 系统管理（管理员）',
    body: '「系统管理」页签（管理员身份 admin）：维护用户（新增 / 编辑 / 停用 / 删除）、部门，以及代理授权（委托人 → 代理人、生效时间，可撤销）。',
  },
];

/** 顶栏「帮助」按钮 & 首次访问横幅共用的新手引导弹窗 */
export function HelpGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="新手引导" footer={null} width={680} onCancel={onClose}>
      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        {GUIDE_STEPS.map((step) => (
          <div key={step.title}>
            <Text strong>{step.title}</Text>
            <Paragraph type="secondary" style={{ margin: 0 }}>
              {step.body}
            </Paragraph>
          </div>
        ))}
        <Card size="small" style={{ background: '#fafafa' }}>
          <Text type="secondary">
            建议：新同学照这份引导，从「请假申请」模板搭出「请假 + 天数分支」或「费用报销 +
            金额分支」，一般 20–30 分钟能完成一次完整发起 → 审批 → 已办流程。
          </Text>
        </Card>
      </Space>
    </Modal>
  );
}
