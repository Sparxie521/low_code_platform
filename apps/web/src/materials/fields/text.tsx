import { Input } from 'antd';

import type { FieldMaterial } from '../types';

export const textMaterial: FieldMaterial = {
  name: 'text',
  kind: 'field',
  title: '单行文本',
  group: '基础组件',
  propsSchema: { label: 'string', placeholder: 'string', required: 'boolean' },
  defaultProps: { label: '单行文本', placeholder: '请输入' },
  runtime: ({ value, onChange, placeholder, disabled }) => (
    <Input
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => {
        onChange?.(event.target.value);
      }}
      placeholder={placeholder}
      disabled={disabled}
    />
  ),
  designer: () => <Input placeholder="单行文本" disabled />,
};
