import { Input, Typography } from 'antd';

import type { FieldMaterial } from '../types';

/**
 * 计算字段：值由 DSL 的 `computed` 表达式算出来（如 total = qty * price），
 * 用户只能看不能改。求值在 FormRenderer 里统一做，这里只负责显示。
 */
export const computedMaterial: FieldMaterial = {
  name: 'computed',
  kind: 'field',
  title: '计算字段',
  group: '基础组件',
  propsSchema: { label: 'string', computed: 'expression' },
  defaultProps: { label: '计算字段' },
  runtime: ({ value, disabled, onChange: _onChange }) => (
    <Input
      readOnly
      value={formatValue(value)}
      disabled={disabled}
      suffix={<Typography.Text type="secondary">自动</Typography.Text>}
    />
  ),
  designer: () => <Input value="自动计算" readOnly disabled />,
};

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value);
}
