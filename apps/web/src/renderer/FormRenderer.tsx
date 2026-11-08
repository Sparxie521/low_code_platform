import { Button, Form, Typography } from 'antd';

import type { FormSchema } from '@lowcode/dsl-schema';

import { FIELD_MATERIAL_MAP } from '../materials';
import type { SelectOption } from '../materials/types';
import { validateValues, type ValidationResult } from './validate';

interface FormRendererProps {
  schema: FormSchema;
  /** 提交（或校验失败）后回传结果，页面拿它展示「校验结果」 */
  onResult?: (result: ValidationResult) => void;
}

function readNumberProp(
  props: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = props?.[key];
  return typeof value === 'number' ? value : undefined;
}

/**
 * 表单渲染器 v1：按 DSL 画出可填的表单。
 *
 * - 只认注册中心里的物料，不认识具体组件
 * - 必填 / 数字 min-max 的规则和 validateValues 来自同一份字段元数据，避免"看着过了、算出来没过"
 * - 提交结果（valid / errors / values）回传给页面，这就是本周要的「校验结果」
 */
export function FormRenderer({ schema, onResult }: FormRendererProps) {
  const [form] = Form.useForm();

  const handleFinish = (values: Record<string, unknown>) => {
    onResult?.(validateValues(schema.fields, values));
  };

  const handleFinishFailed = () => {
    const values = form.getFieldsValue() as Record<string, unknown>;
    const result = validateValues(schema.fields, values);
    onResult?.(
      result.valid
        ? {
            valid: false,
            errors: [{ field: '', label: '', message: '有字段未通过校验' }],
            values,
          }
        : result,
    );
  };

  return (
    <Form form={form} layout="vertical" onFinish={handleFinish} onFinishFailed={handleFinishFailed}>
      {schema.fields.map((field) => {
        const material = FIELD_MATERIAL_MAP[field.type];
        if (!material) {
          return (
            <Typography.Text key={field.name} type="danger">
              未注册的组件：{field.type}
            </Typography.Text>
          );
        }

        const Runtime = material.runtime;
        const options = Array.isArray(field.props?.options)
          ? (field.props.options as SelectOption[])
          : undefined;
        const min = readNumberProp(field.props, 'min');
        const max = readNumberProp(field.props, 'max');

        const rules: Array<Record<string, unknown>> = [];
        if (field.required === true) {
          rules.push({ required: true, message: `请填写${field.label}` });
        }
        if (field.type === 'number' && min !== undefined) {
          rules.push({ type: 'number', min, message: `${field.label}不能小于 ${min}` });
        }
        if (field.type === 'number' && max !== undefined) {
          rules.push({ type: 'number', max, message: `${field.label}不能大于 ${max}` });
        }

        return (
          <Form.Item
            key={field.name}
            name={field.name}
            label={field.label}
            rules={rules.length > 0 ? rules : undefined}
          >
            <Runtime placeholder={field.placeholder} options={options} min={min} max={max} />
          </Form.Item>
        );
      })}
      <Form.Item>
        <Button type="primary" htmlType="submit">
          提交
        </Button>
      </Form.Item>
    </Form>
  );
}
