import React, { useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Form, Input, InputNumber, Switch, Select, Button, Space } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import type { RootState } from '../store';
import { updateField, DEFAULT_MATERIALS } from '../store/designerSlice';
import { findNode } from '../utils/tree';
import type { PropSchemaField, FieldRule, MaterialNode, MaterialProp } from '../types/designer';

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

  const material = DEFAULT_MATERIALS.find((m) => m.type === field.type);
  const schema = material?.propsSchema || {};
  const rules = field.rules ?? [];

  const update = (changes: Partial<MaterialNode>, merge = true) => {
    dispatch(updateField({ id: field.id, changes, merge }));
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
          />
        );
      case 'number':
        return (
          <InputNumber
            value={typeof val === 'number' ? val : undefined}
            min={cfg.minimum}
            max={cfg.maximum}
            onChange={onChange}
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
    newRules[index] = { ...newRules[index], [key]: value };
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
          <Input value={field.label} onChange={(e) => update({ label: e.target.value })} />
        </Form.Item>
        <Form.Item label="字段名 (Name)">
          <Input value={field.name} onChange={(e) => update({ name: e.target.value })} />
        </Form.Item>

        {Object.entries(schema).map(([key, cfg]) => (
          <Form.Item key={key} label={cfg.title}>
            {renderPropControl(key, cfg)}
          </Form.Item>
        ))}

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
                      { label: '大于', value: '>' },
                      { label: '小于', value: '<' },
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

        <Form.Item label="计算表达式 (computed)">
          <Input
            placeholder="例如: price * count"
            value={field.computed}
            onChange={(e) => update({ computed: e.target.value })}
          />
        </Form.Item>
      </Form>
    </div>
  );
};
