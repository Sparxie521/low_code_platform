import { Input } from 'antd';

import type { FieldMaterial } from '../types';

/**
 * 日期先直接用原生日期控件（值就是 'YYYY-MM-DD' 字符串），
 * 好处是 DSL 里存的一直是纯文本，导出 JSON、落库都不用处理 Dayjs 序列化。
 * 需要日期区间或格式化时，再换 antd DatePicker（那时要处理 dayjs）。
 */
export const dateMaterial: FieldMaterial = {
  name: 'date',
  kind: 'field',
  title: '日期',
  group: '基础组件',
  propsSchema: { label: 'string', required: 'boolean' },
  defaultProps: { label: '日期' },
  runtime: ({ value, onChange, disabled }) => (
    <Input
      type="date"
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => {
        onChange?.(event.target.value);
      }}
      disabled={disabled}
    />
  ),
  designer: () => <Input type="date" disabled />,
};
