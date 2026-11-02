import { Button, Form, Typography } from 'antd';

import type { FormSchema } from '@lowcode/dsl-schema';

import { FIELD_MATERIAL_MAP } from '../materials';
import type { SelectOption } from '../materials/types';

interface FormRendererProps {
  schema: FormSchema;
  onSubmit?: (values: Record<string, unknown>) => void;
}

/**
 * 按 DSL 渲染表单：只认注册中心里的物料，不认识具体组件。
 * 第 3 周补 visibleWhen / computed 联动；第 4 周补字段级校验。
 */
export function FormRenderer({ schema, onSubmit }: FormRendererProps) {
  return (
    <Form
      layout="vertical"
      onFinish={(values: Record<string, unknown>) => {
        onSubmit?.(values);
      }}
    >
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

        return (
          <Form.Item
            key={field.name}
            name={field.name}
            label={field.label}
            rules={
              field.required ? [{ required: true, message: `请填写${field.label}` }] : undefined
            }
          >
            <Runtime placeholder={field.placeholder} options={options} />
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
