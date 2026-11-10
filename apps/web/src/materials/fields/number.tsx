import { InputNumber } from 'antd';

import type { FieldMaterial } from '../types';

export const numberMaterial: FieldMaterial = {
  name: 'number',
  kind: 'field',
  title: '数字',
  group: '基础组件',
  propsSchema: { label: 'string', placeholder: 'string', min: 'number', max: 'number' },
  defaultProps: { label: '数字', placeholder: '请输入数字' },
  runtime: ({ value, onChange, placeholder, disabled }) => (
    <InputNumber
      style={{ width: '100%' }}
      value={typeof value === 'number' ? value : null}
      onChange={(next) => {
        onChange?.(next);
      }}
      placeholder={placeholder}
      disabled={disabled}
    />
  ),
  designer: () => <InputNumber style={{ width: '100%' }} placeholder="数字" disabled />,
};
