import { DSL_SCHEMA_VERSION, type FormSchema } from '@lowcode/dsl-schema';

/**
 * 示例表单：设备借用申请（第 4 周演示用）。
 *
 * 包含本周需要验证的三件事：
 * - 联动：借用天数 > 7 时，延期理由变为必填（rules）
 * - 计算字段：总价 = 单价 × 数量（computed）
 * - 常规校验：必填、数字范围、日期范围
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
      // 借用天数由借用时间算出来（含首尾：11-01 → 11-10 是 10 天），用户不用手填
      type: 'computed',
      name: 'days',
      label: '借用天数',
      computed: 'dateDiff(period.start, period.end) + 1',
    },
    {
      type: 'textarea',
      name: 'reason',
      label: '延期理由',
      placeholder: '超过 7 天需要说明原因',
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
      type: 'number',
      name: 'price',
      label: '单价(元)',
      placeholder: '0',
      props: { min: 0 },
    },
    {
      type: 'number',
      name: 'qty',
      label: '数量',
      placeholder: '1',
      props: { min: 1, max: 99 },
    },
    {
      type: 'computed',
      name: 'total',
      label: '总价(元)',
      computed: 'price * qty',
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
  rules: [
    {
      when: 'days > 7',
      target: 'reason',
      effect: 'require',
      description: '借用天数超过 7 天时，延期理由必填',
    },
  ],
};
