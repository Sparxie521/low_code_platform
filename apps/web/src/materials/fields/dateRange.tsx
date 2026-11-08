import { Input, Space } from 'antd';

import type { DateRangeValue, FieldMaterial } from '../types';

function toRange(value: unknown): DateRangeValue {
  if (typeof value !== 'object' || value === null) return {};
  const candidate = value as DateRangeValue;
  return { start: candidate.start, end: candidate.end };
}

/**
 * 日期范围：两个原生日期框，值保持 { start, end } 两个字符串。
 * 不引 Dayjs，DSL 和提交结果都是纯文本，方便落库和导出。
 */
export const dateRangeMaterial: FieldMaterial = {
  name: 'dateRange',
  kind: 'field',
  title: '日期范围',
  group: '基础组件',
  propsSchema: { label: 'string', required: 'boolean' },
  defaultProps: { label: '日期范围' },
  runtime: ({ value, onChange, disabled }) => {
    const range = toRange(value);
    return (
      <Space.Compact style={{ width: '100%' }}>
        <Input
          type="date"
          style={{ width: '50%' }}
          value={range.start ?? ''}
          onChange={(event) => {
            onChange?.({ ...range, start: event.target.value });
          }}
          disabled={disabled}
          aria-label="开始日期"
        />
        <Input
          type="date"
          style={{ width: '50%' }}
          value={range.end ?? ''}
          onChange={(event) => {
            onChange?.({ ...range, end: event.target.value });
          }}
          disabled={disabled}
          aria-label="结束日期"
        />
      </Space.Compact>
    );
  },
  designer: () => (
    <Space.Compact style={{ width: '100%' }}>
      <Input type="date" style={{ width: '50%' }} disabled />
      <Input type="date" style={{ width: '50%' }} disabled />
    </Space.Compact>
  ),
};
