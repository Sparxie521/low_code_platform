import { Switch } from 'antd';

import type { FieldMaterial } from '../types';

export const switchMaterial: FieldMaterial = {
  name: 'switch',
  kind: 'field',
  title: '开关',
  group: '基础组件',
  propsSchema: { label: 'string' },
  defaultProps: { label: '开关' },
  // 只用 value / onChange（不写 valuePropName），和其余物料保持同一套注入方式
  runtime: ({ value, onChange, disabled }) => (
    <Switch
      checked={value === true}
      onChange={(next) => {
        onChange?.(next);
      }}
      disabled={disabled}
    />
  ),
  designer: () => <Switch disabled />,
};
