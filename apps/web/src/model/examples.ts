import { DSL_SCHEMA_VERSION, type FormSchema } from '@lowcode/dsl-schema';

/**
 * 示例表单：设备借用申请。
 * 用途有两个：演示时一键加载；给 D 的接口和 A 的 Schema 当联调样例。
 */
export const DEVICE_BORROW_SCHEMA: FormSchema = {
  schemaVersion: DSL_SCHEMA_VERSION,
  id: 'example-device-borrow',
  name: '设备借用申请',
  fields: [
    {
      type: 'text',
      name: 'device',
      label: '设备名称',
      required: true,
      placeholder: '请输入设备名称',
    },
    {
      type: 'number',
      name: 'value',
      label: '设备价值(元)',
      placeholder: '0',
      props: { min: 0, max: 1000000 },
    },
    {
      type: 'dateRange',
      name: 'period',
      label: '借用时间',
    },
    {
      type: 'select',
      name: 'category',
      label: '设备类型',
      props: {
        options: [
          { label: '普通设备', value: 'normal' },
          { label: '贵重设备', value: 'expensive' },
        ],
      },
    },
    {
      type: 'textarea',
      name: 'reason',
      label: '借用事由',
      required: true,
      placeholder: '说明用途和使用场景',
    },
    {
      type: 'userSelect',
      name: 'applicant',
      label: '申请人',
    },
    {
      type: 'switch',
      name: 'needTraining',
      label: '需要培训',
    },
  ],
};
