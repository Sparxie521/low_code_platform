import { Select } from 'antd';

import type { FieldMaterial } from '../types';

const DEFAULT_OPTIONS = [
  { label: '选项一', value: 'one' },
  { label: '选项二', value: 'two' },
];

export const selectMaterial: FieldMaterial = {
  name: 'select',
  kind: 'field',
  title: '下拉选择',
  group: '基础组件',
  propsSchema: { label: 'string', placeholder: 'string', options: 'array' },
  defaultProps: { label: '下拉选择', placeholder: '请选择', options: DEFAULT_OPTIONS },
  runtime: ({ value, onChange, placeholder, options, disabled }) => (
    <Select
      value={typeof value === 'string' ? value : undefined}
      onChange={(next: string) => {
        onChange?.(next);
      }}
      placeholder={placeholder}
      options={options ?? DEFAULT_OPTIONS}
      disabled={disabled}
      allowClear
    />
  ),
  designer: () => <Select placeholder="下拉选择" options={DEFAULT_OPTIONS} disabled />,
};
