import { Injectable } from '@nestjs/common';
import * as ejs from 'ejs';
import JSZip from 'jszip';
import { buildFormIR, buildFlowIR } from './ir-builder';

interface CodegenBody {
  formDsl: { fields?: Array<Record<string, unknown>> };
  flowDsl: { nodes?: Array<Record<string, unknown>> };
}

@Injectable()
export class CodegenService {
  async generateProject(body: CodegenBody): Promise<Buffer> {
    const { formFields } = buildFormIR(body.formDsl);
    buildFlowIR(body.flowDsl);

    const formComponentTpl = `
import React from 'react';
import { Form, Input, InputNumber, Button, Card, message } from 'antd';

const DeviceBorrowForm = () => {
  const [form] = Form.useForm();

  const onFinish = (values: Record<string, unknown>) => {
    message.success('提交成功，即将发起流程！');
    console.log('表单快照数据:', values);
  };

  return (
    <Card title="设备借用申请" style={{ maxWidth: 600, margin: '40px auto' }}>
      <Form form={form} layout="vertical" onFinish={onFinish}>
        <% formFields.forEach(function(field) { %>
          <Form.Item label="<%= field.label %>" name="<%= field.name %>" <%= field.required ? 'rules={[{ required: true, message: "此项为必填项" }]}' : '' %>>
            <% if (field.type === 'number') { %>
              <InputNumber style={{ width: '100%' }} placeholder="请输入<%= field.label %>" />
            <% } else if (field.type === 'textarea') { %>
              <Input.TextArea rows={3} placeholder="请输入<%= field.label %>" />
            <% } else { %>
              <Input placeholder="请输入<%= field.label %>" />
            <% } %>
          </Form.Item>
        <% }); %>
        <Form.Item>
          <Button type="primary" htmlType="submit" block>提交审批</Button>
        </Form.Item>
      </Form>
    </Card>
  );
};

export default DeviceBorrowForm;
    `;

    const generatedCode = ejs.render(formComponentTpl, { formFields });

    const zip = new JSZip();
    zip.file('src/DeviceBorrowForm.tsx', generatedCode);
    zip.file(
      'package.json',
      JSON.stringify(
        {
          name: 'device-borrow-demo',
          version: '1.0.0',
          dependencies: {
            react: '^18.2.0',
            'react-dom': '^18.2.0',
            antd: '^5.0.0',
          },
        },
        null,
        2,
      ),
    );

    return zip.generateAsync({ type: 'nodebuffer' });
  }
}
