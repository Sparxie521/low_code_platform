import React from 'react';
import {
  Input, InputNumber, Select, Radio, Checkbox, DatePicker,
  Switch, Rate, Slider, Upload, Button, Form,
} from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { MaterialNode } from '../types/designer';

interface Props {
  node: MaterialNode;
  value?: any;
  onChange?: (val: any) => void;
  disabled?: boolean;
  isMobile?: boolean;
}

export const FormRenderer: React.FC<Props> = ({ node, value, onChange, disabled = false, isMobile = false }) => {
  const common = { value, onChange, disabled, ...node.props };

  switch (node.type) {
    case 'input':
      return <Input {...common} />;
    case 'textarea':
      return <Input.TextArea {...common} />;
    case 'number':
      return <InputNumber style={{ width: '100%' }} {...common} />;
    case 'select':
      return <Select options={node.props.options} style={{ width: '100%' }} {...common} />;
    case 'radio':
      return <Radio.Group options={node.props.options} {...common} />;
    case 'checkbox':
      return <Checkbox.Group options={node.props.options} {...common} />;
    case 'date':
      return <DatePicker style={{ width: '100%' }} {...common} />;
    case 'dateRange':
      return <DatePicker.RangePicker style={{ width: '100%' }} {...common} />;
    case 'switch':
      return <Switch checked={value} onChange={onChange} disabled={disabled} />;
    case 'rate':
      return <Rate {...common} />;
    case 'slider':
      return <Slider {...common} />;
    case 'upload':
      return (
        <Upload>
          <Button icon={<UploadOutlined />}>点击上传</Button>
        </Upload>
      );
    case 'group':
      return (
        <div style={{ border: '1px solid #e0e0e0', padding: 12, borderRadius: 4 }}>
          <div style={{ fontWeight: 'bold', marginBottom: 8 }}>{node.props.title || '分组'}</div>
          {node.children?.map(child => (
            <Form.Item key={child.id} name={child.name} label={child.label}>
              <FormRenderer node={child} disabled={disabled} />
            </Form.Item>
          ))}
        </div>
      );
   case 'grid': {
      const cols = isMobile ? 1 : (node.props.columns || 2);
      return (
        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          gap: isMobile ? 8 : 12
        }}>
          {node.children?.map(child => (
            <FormRenderer key={child.id} node={child} disabled={disabled} isMobile={isMobile} />
          ))}
        </div>
      );
    }
    default:
      return <div>未知组件: {node.type}</div>;
  }
};
