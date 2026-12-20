import { useState } from 'react';
import { Button, Card, Col, Empty, Input, Modal, Row, Space, Tag, Typography, message } from 'antd';

import type { FormSchema } from '@lowcode/dsl-schema';

import {
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  renameTemplate,
  saveTemplate,
  type FormTemplate,
} from '../model/templates';

interface TemplatesPageProps {
  /** 当前画布的表单，用于「存为模板」 */
  currentSchema: FormSchema;
  onUse: (template: FormTemplate) => Promise<void>;
}

type ModalState =
  | { kind: 'copy'; template: FormTemplate }
  | { kind: 'rename'; template: FormTemplate }
  | { kind: 'save-current' }
  | null;

const { Text, Paragraph } = Typography;

/**
 * 模板库（FT-06）：三个内置模板（请假 / 报销 / 设备借用）+ 自定义模板。
 * 自定义模板支持复制、改名、改说明、保存、删除，存在浏览器本地。
 */
export function TemplatesPage({ currentSchema, onUse }: TemplatesPageProps) {
  const [templates, setTemplates] = useState<FormTemplate[]>(() => listTemplates());
  const [modal, setModal] = useState<ModalState>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [using, setUsing] = useState<string>();

  const reload = () => setTemplates(listTemplates());

  const openModal = (next: ModalState) => {
    if (next?.kind === 'copy') {
      setName(`${next.template.name}（副本）`);
      setDescription(next.template.description);
    } else if (next?.kind === 'rename') {
      setName(next.template.name);
      setDescription(next.template.description);
    } else if (next?.kind === 'save-current') {
      setName(`${currentSchema.name}（自定义）`);
      setDescription('');
    }
    setModal(next);
  };

  const handleConfirm = () => {
    if (!modal) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      message.warning('模板名称不能为空');
      return;
    }

    if (modal.kind === 'copy') {
      const copied = duplicateTemplate(modal.template.id, trimmedName);
      if (!copied) {
        message.error('复制的模板不存在');
        return;
      }
      renameTemplate(copied.id, { name: trimmedName, description });
      message.success('已复制为自定义模板');
    } else if (modal.kind === 'rename') {
      renameTemplate(modal.template.id, { name: trimmedName, description });
      message.success('已保存模板信息');
    } else if (modal.kind === 'save-current') {
      saveTemplate({ name: trimmedName, description, schema: currentSchema }, undefined);
      message.success('已把当前画布存为模板');
    }
    setModal(null);
    reload();
  };

  const handleUse = async (template: FormTemplate) => {
    setUsing(template.id);
    try {
      await onUse(template);
      message.success(`已从「${template.name}」创建应用草稿`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '创建应用失败');
    } finally {
      setUsing(undefined);
    }
  };

  const handleDelete = (template: FormTemplate) => {
    if (deleteTemplate(template.id)) {
      message.success('已删除自定义模板');
      reload();
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        size="small"
        title="模板库"
        extra={
          <Button size="small" onClick={() => openModal({ kind: 'save-current' })}>
            把当前画布存为模板
          </Button>
        }
      >
        <Paragraph type="secondary" style={{ marginTop: 0 }}>
          内置模板只读；「复制为自定义」之后可以改名、改说明、直接用。自定义模板存在浏览器本地，刷新还在。
        </Paragraph>

        {templates.length === 0 ? (
          <Empty description="还没有模板" />
        ) : (
          <Row gutter={[12, 12]}>
            {templates.map((template) => (
              <Col key={template.id} xs={24} md={12} lg={8}>
                <Card
                  size="small"
                  className="template-card"
                  title={
                    <Space size={8}>
                      <Text strong>{template.name}</Text>
                      <Tag color={template.builtin ? 'blue' : 'green'}>
                        {template.builtin ? '内置' : '自定义'}
                      </Tag>
                    </Space>
                  }
                >
                  <Paragraph type="secondary" style={{ minHeight: 44 }}>
                    {template.description || '（暂无说明）'}
                  </Paragraph>
                  <Text type="secondary">{template.schema.fields.length} 个字段</Text>
                  <div style={{ marginTop: 12 }}>
                    <Space wrap>
                      <Button
                        type="primary"
                        size="small"
                        aria-label="使用"
                        loading={using === template.id}
                        disabled={using !== undefined}
                        onClick={() => void handleUse(template)}
                      >
                        使用
                      </Button>
                      <Button size="small" onClick={() => openModal({ kind: 'copy', template })}>
                        复制为自定义
                      </Button>
                      {template.builtin ? null : (
                        <>
                          <Button
                            size="small"
                            onClick={() => openModal({ kind: 'rename', template })}
                          >
                            改名
                          </Button>
                          <Button size="small" danger onClick={() => handleDelete(template)}>
                            删除
                          </Button>
                        </>
                      )}
                    </Space>
                  </div>
                </Card>
              </Col>
            ))}
          </Row>
        )}
      </Card>

      <Modal
        wrapClassName="template-modal"
        open={modal !== null}
        title={
          modal?.kind === 'copy'
            ? '复制为自定义模板'
            : modal?.kind === 'rename'
              ? '改名 / 改说明'
              : '把当前画布存为模板'
        }
        okText="保存"
        cancelText="取消"
        onOk={handleConfirm}
        onCancel={() => setModal(null)}
      >
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <label className="property-field">
            <Text type="secondary">模板名称</Text>
            <Input
              value={name}
              placeholder="例：请假申请（我的版本）"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="property-field">
            <Text type="secondary">模板说明</Text>
            <Input.TextArea
              rows={3}
              value={description}
              placeholder="一句话说明这个模板的用途"
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </Space>
      </Modal>
    </Space>
  );
}
