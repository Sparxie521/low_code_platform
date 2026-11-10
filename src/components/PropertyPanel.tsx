import React, { useMemo, useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Form, Input, InputNumber, Switch, Select, Button, Space } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import type { RootState } from '../store';
import { updateField, DEFAULT_MATERIALS } from '../store/designerSlice';
import { findNode } from '../utils/tree';
import type { PropSchemaField, FieldRule } from '../types/designer';

export const PropertyPanel: React.FC = () => {
  const dispatch = useDispatch();
  const { fields, selectedId } = useSelector((s: RootState) => s.designer);
  const field = useMemo(() => (selectedId ? findNode(fields, selectedId) : null), [fields, selectedId]);

  // 本地维护规则状态，避免每次输入都推历史
  const [rules, setRules] = useState<FieldRule[]>([]);
  
  useEffect(() => {
    if (field?.rules) {
      setRules(field.rules);
    } else {
      setRules([]);
    }
  }, [field?.id, field?.rules]);

  if (!field) {
    return <div style={{ padding: 20, color: '#999' }}>选中画布中的字段以编辑属性</div>;
  }

  const material = DEFAULT_MATERIALS.find(m => m.type === field.type);
  const schema = material?.propsSchema || {};

  const update = (changes: any, merge = true) => {
    dispatch(updateField({ id: field.id, changes, merge }));
  };

  const renderPropControl = (key: string, cfg: PropSchemaField) => {
    const val = field.props?.[key];
    const onChange = (v: any) => update({ props: { ...field.props, [key]: v } });
    switch (cfg.type) {
      case 'string': return <Input value={val} onChange={e => onChange(e.target.value)} />;
      case 'number': return <InputNumber value={val} min={cfg.minimum} max={cfg.maximum} onChange={onChange} style={{ width: '100%' }} />;
      case 'boolean': return <Switch checked={!!val} onChange={onChange} />;
      case 'enum': return <Select value={val} onChange={onChange} options={cfg.enum} style={{ width: '100%' }} />;
      default: return null;
    }
  };

  // 联动规则操作
  const handleAddRule = () => {
    const newRules = [...rules, { triggerField: '', operator: '==' as const, value: '', action: 'show' as const }];
    setRules(newRules);
    update({ rules: newRules });
  };

  const handleRuleChange = (index: number, key: keyof FieldRule, value: any) => {
    const newRules = [...rules];
    newRules[index] = { ...newRules[index], [key]: value };
    setRules(newRules);
    update({ rules: newRules });
  };

  const handleDeleteRule = (index: number) => {
    const newRules = rules.filter((_, i) => i !== index);
    setRules(newRules);
    update({ rules: newRules });
  };

  return (
    <div style={{ padding: 16 }}>
      <h3>属性配置</h3>
      <Form layout="vertical" size="small">
        <Form.Item label="字段标签 (Label)">
          <Input value={field.label} onChange={e => update({ label: e.target.value })} />
        </Form.Item>
        <Form.Item label="字段名 (Name)">
          <Input value={field.name} onChange={e => update({ name: e.target.value })} />
        </Form.Item>
        
        {Object.entries(schema).map(([key, cfg]) => (
          <Form.Item key={key} label={cfg.title}>
            {renderPropControl(key, cfg)}
          </Form.Item>
        ))}

        {/* 联动规则可视化配置 */}
        <Form.Item label="联动规则配置">
          {rules.map((rule, idx) => (
            <div key={idx} style={{ border: '1px solid #eee', padding: 8, marginBottom: 8, borderRadius: 4 }}>
              <Space direction="vertical" style={{ width: '100%' }}>
                <Select 
                  placeholder="选择触发字段" 
                  value={rule.triggerField} 
                  onChange={v => handleRuleChange(idx, 'triggerField', v)}
                  options={fields.filter((f: any) => f.id !== field.id).map((f: any) => ({ label: f.label, value: f.name }))} 
                />
                <Space>
                  <Select value={rule.operator} onChange={v => handleRuleChange(idx, 'operator', v)}
                    options={[{label:'等于',value:'=='},{label:'大于',value:'>'},{label:'小于',value:'<'}]} />
                  <Input value={rule.value} onChange={e => handleRuleChange(idx, 'value', e.target.value)} placeholder="值" />
                </Space>
                <Space>
                  <span>则：</span>
                  <Select value={rule.action} onChange={v => handleRuleChange(idx, 'action', v)}
                    options={[{label:'显示',value:'show'},{label:'隐藏',value:'hide'},{label:'必填',value:'required'}]} />
                </Space>
                <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => handleDeleteRule(idx)}>删除此条</Button>
              </Space>
            </div>
          ))}
          <Button type="dashed" block icon={<PlusOutlined />} onClick={handleAddRule}>添加联动规则</Button>
        </Form.Item>

        <Form.Item label="计算表达式 (computed)">
          <Input
            placeholder="例如: price * count"
            value={field.computed}
            onChange={e => update({ computed: e.target.value })}
          />
        </Form.Item>
      </Form>
    </div>
  );
};