import React, { useState } from 'react';
import { Modal, Button, Form } from 'antd';
import { DesktopOutlined, MobileOutlined } from '@ant-design/icons';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import { FormRenderer } from './FormRenderer';

export const PreviewPanel: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { fields } = useSelector((s: RootState) => s.designer);
  const [device, setDevice] = useState<'pc' | 'mobile'>('pc');
  const [form] = Form.useForm();
  
  // 👇 实时监听整个表单的值，用于计算联动
  const formValues = Form.useWatch([], form) || {};

  return (
    <Modal
      title="表单预览"
      open={visible}
      onCancel={onClose}
      footer={null}
      width={device === 'pc' ? 800 : 400}
      destroyOnClose // 每次关闭销毁，确保重新打开时状态干净
    >
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <Button type={device === 'pc' ? 'primary' : 'default'} icon={<DesktopOutlined />} onClick={() => setDevice('pc')} style={{ marginRight: 8 }}>PC端</Button>
        <Button type={device === 'mobile' ? 'primary' : 'default'} icon={<MobileOutlined />} onClick={() => setDevice('mobile')}>移动端</Button>
      </div>
      
      <div style={{
        border: '1px solid #ddd', padding: 20,
        width: device === 'pc' ? '100%' : 320,
        margin: '0 auto', minHeight: 400, transition: 'width 0.3s',
      }}>
        <Form form={form} layout="vertical">
          {fields.map((field: any) => {
          
            let isHidden = false;
            let isRequired = false;

            if (field.rules && field.rules.length > 0) {
              field.rules.forEach((rule: any) => {
                const triggerValue = formValues?.[rule.triggerField];
                let matched = false;
                if (rule.operator === '==') matched = triggerValue == rule.value;
                if (rule.operator === '>') matched = Number(triggerValue) > Number(rule.value);
                if (rule.operator === '<') matched = Number(triggerValue) < Number(rule.value);
                
                if (matched) {
                  if (rule.action === 'hide') isHidden = true;
                  if (rule.action === 'required') isRequired = true;
                }
              });
            }

            if (isHidden) return null; // 隐藏则直接不渲染

            return (
              <Form.Item 
                key={field.id} 
                name={field.name} 
                label={field.label} 
                rules={[{ required: isRequired, message: `请输入${field.label}` }]}
              >
                <FormRenderer node={field} />
              </Form.Item>
            );
          })}
        </Form>
      </div>
    </Modal>
  );
};