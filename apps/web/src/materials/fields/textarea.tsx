import { Input } from 'antd';

import type { FieldMaterial } from '../types';

export const textareaMaterial: FieldMaterial = {
  name: 'textarea',
  kind: 'field',
  title: '多行文本',
  group: '基础组件',
  propsSchema: { label: 'string', placeholder: 'string', required: 'boolean' },
  defaultProps: { label: '多行文本', placeholder: '请输入', required: false },
  runtime: ({ id, value, onChange, placeholder, disabled }) => (
    <Input.TextArea
      id={id}
      rows={3}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => {
        onChange?.(event.target.value);
      }}
      placeholder={placeholder}
      disabled={disabled}
    />
  ),
};
