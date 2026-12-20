import React, { useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Form, Input, InputNumber, Switch, Select, Button, Space, Divider } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import type { RootState } from '../store';
import { updateField, DEFAULT_MATERIALS, breakHistoryMerge } from '../store/designerSlice';
import { materialRegistry } from '../utils/materialRegistry';
import { findNode } from '../utils/tree';
import { validateExpression } from '../utils/compute';
import type {
  PropSchemaField,
  FieldRule,
  MaterialNode,
  MaterialProp,
  FieldOption,
} from '../types/designer';

/** 有 options 可编辑的字段类型 */
const OPTION_TYPES = new Set(['select', 'radio', 'checkbox']);

/** 根据类型返回默认值控件 */
function renderDefaultValueControl(type: string, value: unknown, onChange: (v: unknown) => void) {
  switch (type) {
    case 'input':
    case 'textarea':
      return (
        <Input
          placeholder="可选"
          value={typeof value === 'string' ? value : undefined}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      );
    case 'number':
    case 'slider':
      return (
        <InputNumber
          placeholder="可选"
          value={typeof value === 'number' ? value : undefined}
          onChange={(v) => onChange(v ?? undefined)}
          style={{ width: '100%' }}
        />
      );
    case 'select':
      return (
        <Input
          placeholder="值（非 label）"
          value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'radio':
      return (
        <Input
          placeholder="值（非 label）"
          value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'checkbox':
      return (
        <Input
          placeholder="多个值用逗号分隔，如 a,b,c"
          value={Array.isArray(value) ? value.join(',') : typeof value === 'string' ? value : ''}
          onChange={(e) => {
            const raw = e.target.value.trim();
            onChange(raw ? raw.split(',').map((s) => s.trim()) : undefined);
          }}
        />
      );
    case 'switch':
    case 'rate':
      return (
        <InputNumber
          placeholder="可选"
          value={
            typeof value === 'number' || typeof value === 'boolean' ? (value as number) : undefined
          }
          onChange={(v) => onChange(v === undefined ? undefined : v)}
          style={{ width: '100%' }}
        />
      );
    default:
      return null;
  }
}

export const PropertyPanel: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId } = useSelector((s: RootState) => s.designer);
  const field = useMemo(
    () => (selectedId ? findNode(fields, selectedId) : null),
    [fields, selectedId],
  );

  if (!field) {
    return <div style={{ padding: 20, color: '#999' }}>选中画布中的字段以编辑属性</div>;
  }

  const computedError = validateExpression(field.computed);

  const material =
    materialRegistry.get(field.type) ?? DEFAULT_MATERIALS.find((m) => m.type === field.type);
  const schema = material?.propsSchema || {};
  const rules = field.rules ?? [];
  const isOptionField = OPTION_TYPES.has(field.type);
  const options =
    isOptionField && Array.isArray(field.props.options)
      ? (field.props.options as FieldOption[])
      : [];

  const update = (changes: Partial<MaterialNode>, merge = true) => {
    dispatch(
      updateField({
        id: field.id,
        changes,
        merge,
        mergeKey: `${field.id}:${Object.keys(changes).join(',')}`,
      }),
    );
  };

  const updateOptions = (newOptions: FieldOption[]) => {
    update({ props: { ...field.props, options: newOptions } });
  };

  const handleAddOption = () => {
    const next: FieldOption[] = [
      ...options,
      { label: `选项${options.length + 1}`, value: `opt_${Date.now()}` },
    ];
    updateOptions(next);
  };

  const handleOptionChange = (idx: number, key: 'label' | 'value', val: string) => {
    const next = options.map((o, i) => (i === idx ? { ...o, [key]: val } : o));
    updateOptions(next);
  };

  const handleDeleteOption = (idx: number) => {
    updateOptions(options.filter((_, i) => i !== idx));
  };

  const renderPropControl = (key: string, cfg: PropSchemaField) => {
    const val = field.props?.[key];
    const onChange = (value: MaterialProp) => update({ props: { ...field.props, [key]: value } });
    switch (cfg.type) {
      case 'string':
        return (
          <Input
            value={typeof val === 'string' ? val : undefined}
            onChange={(event) => onChange(event.target.value)}
            onBlur={() => dispatch(breakHistoryMerge())}
          />
        );
      case 'number':
        return (
          <InputNumber
            value={typeof val === 'number' ? val : undefined}
            min={cfg.minimum}
            max={cfg.maximum}
            onChange={onChange}
            onBlur={() => dispatch(breakHistoryMerge())}
            style={{ width: '100%' }}
          />
        );
      case 'boolean':
        return <Switch checked={!!val} onChange={onChange} />;
      case 'enum':
        return (
          <Select
            value={typeof val === 'string' || typeof val === 'number' ? val : undefined}
            onChange={onChange}
            options={cfg.enum}
            style={{ width: '100%' }}
          />
        );
      default:
        return null;
    }
  };

  // 联动规则操作
  const handleAddRule = () => {
    const newRules = [
      ...rules,
      { triggerField: '', operator: '==' as const, value: '', action: 'show' as const },
    ];
    update({ rules: newRules });
  };

  const handleRuleChange = <Key extends keyof FieldRule>(
    index: number,
    key: Key,
    value: FieldRule[Key],
  ) => {
    const newRules = [...rules];
    const current = newRules[index];
    if (!current) return;
    newRules[index] = { ...current, [key]: value };
    update({ rules: newRules });
  };

  const handleDeleteRule = (index: number) => {
    const newRules = rules.filter((_, i) => i !== index);
    update({ rules: newRules });
  };

  return (
    <div style={{ padding: 16 }}>
      <h3>属性配置</h3>
      <Form layout="vertical" size="small">
        <Form.Item label="字段标签 (Label)">
          <Input
            value={field.label}
            onChange={(e) => update({ label: e.target.value })}
            onBlur={() => dispatch(breakHistoryMerge())}
          />
        </Form.Item>
        <Form.Item label="字段名 (Name)">
          <Input
            value={field.name}
            onChange={(e) => update({ name: e.target.value })}
            onBlur={() => dispatch(breakHistoryMerge())}
          />
        </Form.Item>

        {/* 独立必填配置 */}
        <Form.Item label="必填">
          <Switch
            checked={!!field.required}
            onChange={(checked) => update({ required: checked })}
          />
        </Form.Item>

        {/* 组件专属 schema 属性 */}
        {Object.entries(schema).map(([key, cfg]) => (
          <Form.Item key={key} label={cfg.title}>
            {renderPropControl(key, cfg)}
          </Form.Item>
        ))}

        {/* 下拉/单选/多选：选项编辑 */}
        {isOptionField && (
          <>
            <Divider plain>选项管理</Divider>
            <Form.Item label="可选项">
              <Space direction="vertical" style={{ width: '100%' }}>
                {options.map((opt, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Input
                      placeholder="label"
                      value={opt.label}
                      onChange={(e) => handleOptionChange(idx, 'label', e.target.value)}
                      size="small"
                      style={{ flex: 1 }}
                    />
                    <Input
                      placeholder="value"
                      value={String(opt.value)}
                      onChange={(e) => handleOptionChange(idx, 'value', e.target.value)}
                      size="small"
                      style={{ flex: 1 }}
                    />
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleDeleteOption(idx)}
                    />
                  </div>
                ))}
                <Button
                  type="dashed"
                  block
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={handleAddOption}
                >
                  添加选项
                </Button>
              </Space>
            </Form.Item>
          </>
        )}

        {/* 基础校验配置 */}
        {(field.type === 'input' || field.type === 'textarea') && (
          <>
            <Divider plain>基础校验</Divider>
            <Form.Item label="最小长度">
              <InputNumber
                min={0}
                value={field.minLength}
                onChange={(v) => update({ minLength: v ?? undefined })}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item label="最大长度">
              <InputNumber
                min={0}
                value={field.maxLength}
                onChange={(v) => update({ maxLength: v ?? undefined })}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item label="正则表达式 (pattern)">
              <Input
                placeholder="例如: ^[a-zA-Z0-9]+$"
                value={field.pattern}
                onChange={(e) => update({ pattern: e.target.value || undefined })}
                onBlur={() => dispatch(breakHistoryMerge())}
              />
            </Form.Item>
          </>
        )}

        {(field.type === 'number' || field.type === 'slider') && (
          <>
            <Divider plain>数值范围</Divider>
            <Form.Item label="最小值">
              <InputNumber
                value={field.min}
                onChange={(v) => update({ min: v ?? undefined })}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item label="最大值">
              <InputNumber
                value={field.max}
                onChange={(v) => update({ max: v ?? undefined })}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </>
        )}

        {/* 默认值 */}
        {field.type !== 'group' && field.type !== 'grid' && (
          <>
            <Divider plain>默认值</Divider>
            <Form.Item label="初次加载时的值">
              {renderDefaultValueControl(field.type, field.defaultValue, (v) =>
                update({ defaultValue: v }),
              )}
            </Form.Item>
          </>
        )}

        {/* 联动规则可视化配置 */}
        <Form.Item label="联动规则配置">
          {rules.map((rule, idx) => (
            <div
              key={idx}
              style={{ border: '1px solid #eee', padding: 8, marginBottom: 8, borderRadius: 4 }}
            >
              <Space direction="vertical" style={{ width: '100%' }}>
                <Select
                  placeholder="选择触发字段"
                  value={rule.triggerField}
                  onChange={(v) => handleRuleChange(idx, 'triggerField', v)}
                  options={fields
                    .filter((candidate) => candidate.id !== field.id)
                    .map((candidate) => ({ label: candidate.label, value: candidate.name }))}
                />
                <Space>
                  <Select
                    value={rule.operator}
                    onChange={(v) => handleRuleChange(idx, 'operator', v)}
                    options={[
                      { label: '等于', value: '==' },
                      { label: '不等于', value: '!=' },
                      { label: '大于', value: '>' },
                      { label: '小于', value: '<' },
                      { label: '大于等于', value: '>=' },
                      { label: '小于等于', value: '<=' },
                    ]}
                  />
                  <Input
                    value={String(rule.value)}
                    onChange={(e) => handleRuleChange(idx, 'value', e.target.value)}
                    placeholder="值"
                  />
                </Space>
                <Space>
                  <span>则：</span>
                  <Select
                    value={rule.action}
                    onChange={(v) => handleRuleChange(idx, 'action', v)}
                    options={[
                      { label: '显示', value: 'show' },
                      { label: '隐藏', value: 'hide' },
                      { label: '必填', value: 'required' },
                      { label: '只读', value: 'readonly' },
                    ]}
                  />
                </Space>
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => handleDeleteRule(idx)}
                >
                  删除此条
                </Button>
              </Space>
            </div>
          ))}
          <Button type="dashed" block icon={<PlusOutlined />} onClick={handleAddRule}>
            添加联动规则
          </Button>
        </Form.Item>

        <Form.Item
          label="计算表达式 (computed)"
          extra={
            <span style={{ fontSize: 12 }}>
              写了表达式后该字段在预览中只读，值随其他字段实时计算。
              <br />
              可用函数：dateDiff(开始, 结束) / max() / min() /
              sum()；日期区间字段用「字段名.start」「字段名.end」引用。
              <br />
              例：unitPrice * quantity、dateDiff(borrowRange.start, borrowRange.end) + 1
            </span>
          }
        >
          <Input
            placeholder="例如: price * count"
            value={field.computed}
            status={computedError ? 'error' : undefined}
            onChange={(e) => update({ computed: e.target.value })}
            onBlur={() => dispatch(breakHistoryMerge())}
          />
          {computedError && (
            <div style={{ color: '#cf1322', fontSize: 12, marginTop: 4 }}>{computedError}</div>
          )}
        </Form.Item>
      </Form>
    </div>
  );
};
