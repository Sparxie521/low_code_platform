import { Select } from 'antd';

import type { FieldMaterial } from '../types';

/**
 * 人员选择：现在用固定的假数据，等 D 的用户接口上线后换成 /api/users。
 * 值存用户名（字符串），流程引擎按用户名找审批人。
 */
const MOCK_USERS = [
  { label: '张老师（导师）', value: 'zhang' },
  { label: '李主任（院系）', value: 'li' },
  { label: '王管理员（设备）', value: 'wang' },
];

export const userSelectMaterial: FieldMaterial = {
  name: 'userSelect',
  kind: 'field',
  title: '人员选择',
  group: '基础组件',
  propsSchema: { label: 'string', required: 'boolean' },
  defaultProps: { label: '人员选择', placeholder: '请选择人员', options: MOCK_USERS },
  runtime: ({ value, onChange, placeholder, options, disabled }) => (
    <Select
      showSearch
      value={typeof value === 'string' ? value : undefined}
      onChange={(next: string) => {
        onChange?.(next);
      }}
      placeholder={placeholder}
      options={options ?? MOCK_USERS}
      disabled={disabled}
      allowClear
      optionFilterProp="label"
    />
  ),
  designer: () => <Select placeholder="人员选择" options={MOCK_USERS} disabled />,
};
