import React from 'react';
import type { ComponentProps } from 'react';
import {
  Input,
  InputNumber,
  Select,
  Radio,
  Checkbox,
  DatePicker,
  Switch,
  Rate,
  Slider,
  Upload,
  Button,
  Form,
} from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { MaterialNode } from '../types/designer';
import { materialRegistry } from '../utils/materialRegistry';

interface Props {
  id?: string;
  node: MaterialNode;
  value?: unknown;
  onChange?: (value: unknown) => void;
  disabled?: boolean;
  isMobile?: boolean;
}

export const FormRenderer: React.FC<Props> = ({
  id,
  node,
  value,
  onChange,
  disabled = false,
  isMobile = false,
}) => {
  // DSL 载入的节点可能没有 props，统一兜底避免运行时报错
  const props = node.props ?? {};
  const common = { ...props, id, onChange, disabled: disabled || props.disabled === true };

  switch (node.type) {
    case 'input':
      return <Input {...common} value={value as ComponentProps<typeof Input>['value']} />;
    case 'textarea':
      return (
        <Input.TextArea
          {...common}
          value={value as ComponentProps<typeof Input.TextArea>['value']}
        />
      );
    case 'number':
      return (
        <InputNumber
          style={{ width: '100%' }}
          {...common}
          value={value as ComponentProps<typeof InputNumber>['value']}
        />
      );
    case 'select':
      return (
        <Select
          options={Array.isArray(props.options) ? props.options : undefined}
          style={{ width: '100%' }}
          {...common}
          value={value}
        />
      );
    case 'radio':
      return (
        <Radio.Group
          options={Array.isArray(props.options) ? props.options : undefined}
          {...common}
          value={value}
        />
      );
    case 'checkbox':
      return (
        <Checkbox.Group
          options={Array.isArray(props.options) ? props.options : undefined}
          {...common}
          value={value as ComponentProps<typeof Checkbox.Group>['value']}
        />
      );
    case 'date':
      return (
        <DatePicker
          style={{ width: '100%' }}
          {...common}
          value={value as ComponentProps<typeof DatePicker>['value']}
        />
      );
    case 'dateRange':
      return (
        <DatePicker.RangePicker
          style={{ width: '100%' }}
          {...common}
          value={value as ComponentProps<typeof DatePicker.RangePicker>['value']}
        />
      );
    case 'switch':
      return (
        <Switch
          id={id}
          checked={value as ComponentProps<typeof Switch>['checked']}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'rate':
      return <Rate {...common} value={value as ComponentProps<typeof Rate>['value']} />;
    case 'slider':
      return <Slider {...common} value={value as number | undefined} />;
    case 'upload':
      return (
        <Upload>
          <Button icon={<UploadOutlined />}>点击上传</Button>
        </Upload>
      );
    case 'group':
      return (
        <div style={{ border: '1px solid #e0e0e0', padding: 12, borderRadius: 4 }}>
          <div style={{ fontWeight: 'bold', marginBottom: 8 }}>
            {typeof props.title === 'string' && props.title ? props.title : '分组'}
          </div>
          {node.children?.map((child) => (
            <Form.Item key={child.id} name={child.name} label={child.label}>
              <FormRenderer node={child} disabled={disabled} />
            </Form.Item>
          ))}
        </div>
      );
    case 'grid': {
      const cols = isMobile ? 1 : props.columns || 2;
      return (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, 1fr)`,
            gap: isMobile ? 8 : 12,
          }}
        >
          {node.children?.map((child) => (
            <FormRenderer key={child.id} node={child} disabled={disabled} isMobile={isMobile} />
          ))}
        </div>
      );
    }
    default: {
      // 动态注册的插件物料：有 Runtime 就直接渲染，避免预览出现「未知组件」
      const plugin = materialRegistry.get(node.type);
      if (plugin?.Runtime) {
        const PluginRuntime = plugin.Runtime;
        return <PluginRuntime node={node} disabled={disabled} isMobile={isMobile} />;
      }
      return <div>未知组件: {node.type}</div>;
    }
  }
};
