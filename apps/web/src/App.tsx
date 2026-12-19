import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Button,
  Card,
  Col,
  ConfigProvider,
  Empty,
  Form,
  Input,
  Modal,
  Row,
  Space,
  Tabs,
  Tag,
  Typography,
  App as AntApp,
} from 'antd';
import {
  DndContext,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';

import { Canvas } from './designer/Canvas';
import { Palette } from './designer/Palette';
import { PropertyPanel } from './designer/PropertyPanel';
import { FIELD_MATERIAL_MAP } from './materials';
import type { FieldMaterial } from './materials/types';
import {
  createField,
  DEFAULT_FORM_DETAILS,
  duplicateField,
  formDetails,
  fromFormSchema,
  isFieldName,
  parseFormFile,
  toFormSchema,
  type FormDetails,
} from './model/dsl';
import { DEVICE_BORROW_SCHEMA } from './model/examples';
import { saveDraft } from './model/storage';
import { FormRenderer } from './renderer/FormRenderer';
import type { ValidationResult } from './renderer/validate';
import { RuntimePage } from './runtime/RuntimePage';
import { TemplatesPage } from './templates/TemplatesPage';
import EmbeddedFlowDesigner from './flow-designer/App';
import './flow-designer/styles.css';
import {
  addField,
  clearFields,
  insertField,
  moveField,
  redo,
  removeField,
  replaceFields,
  select,
  undo,
  updateDetails,
  updateField,
} from './store/designerSlice';
import { useAppDispatch, useAppSelector } from './store/hooks';

const { Text } = Typography;

const canvasCollision: CollisionDetection = (args) => {
  const collisions = pointerWithin(args);
  const field = collisions.find(({ id }) => id !== 'canvas');
  return field ? [field] : collisions;
};

const theme = {
  token: {
    colorPrimary: '#176b5d',
    colorText: '#1e2e36',
    colorTextSecondary: '#52636d',
    colorBorder: '#d6e0df',
    borderRadius: 8,
    fontFamily: '"DM Sans", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  },
};

export function App() {
  return (
    <ConfigProvider theme={theme}>
      <AntApp className="app-shell">
        <Workspace />
      </AntApp>
    </ConfigProvider>
  );
}

function Workspace() {
  const { message } = AntApp.useApp();
  const dispatch = useAppDispatch();
  const fields = useAppSelector((state) => state.designer.fields);
  const rules = useAppSelector((state) => state.designer.rules);
  const details = useAppSelector((state) => state.designer.details);
  const selectedId = useAppSelector((state) => state.designer.selectedId);
  const schema = useMemo(() => toFormSchema(fields, rules, details), [fields, rules, details]);
  const [submission, setSubmission] = useState<{
    schema: typeof schema;
    result: ValidationResult;
  } | null>(null);
  const result = submission?.schema === schema ? submission.result : null;
  const [draftSaved, setDraftSaved] = useState(false);
  const [activeTab, setActiveTab] = useState('designer');
  const [helpOpen, setHelpOpen] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const [detailsForm] = Form.useForm<Pick<FormDetails, 'name' | 'description'>>();

  useEffect(() => {
    setDraftSaved(saveDraft(schema));
  }, [schema]);

  const selectedField = fields.find((field) => field.id === selectedId);
  const pastCount = useAppSelector((state) => state.designer.past.length);
  const futureCount = useAppSelector((state) => state.designer.future.length);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    if (activeId.startsWith('palette:')) {
      const type = activeId.slice('palette:'.length);
      if (!Object.hasOwn(FIELD_MATERIAL_MAP, type)) return;
      const material = FIELD_MATERIAL_MAP[type];
      if (!material) return;
      const overIndex = fields.findIndex((field) => field.id === over.id);
      dispatch(
        insertField({
          field: createField(material, fields),
          index: overIndex >= 0 ? overIndex : fields.length,
        }),
      );
      return;
    }

    if (active.id !== over.id) {
      const from = fields.findIndex((field) => field.id === active.id);
      const to = fields.findIndex((field) => field.id === over.id);
      if (from >= 0 && to >= 0) dispatch(moveField({ from, to }));
    }
  };

  useEffect(() => {
    if (activeTab !== 'designer' || editingDetails) return;
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        dispatch(undo());
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        dispatch(redo());
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
    };
  }, [activeTab, dispatch, editingDetails]);

  const handleAdd = (material: FieldMaterial) => {
    dispatch(addField(createField(material, fields)));
  };

  const handleClear = () => {
    dispatch(clearFields());
    message.success('画布已清空');
  };

  const replaceSchema = (next: typeof schema) => {
    dispatch(
      replaceFields({
        fields: fromFormSchema(next),
        rules: next.rules ?? [],
        details: formDetails(next),
      }),
    );
    setActiveTab('designer');
  };

  const handleLoadExample = () => {
    replaceSchema(DEVICE_BORROW_SCHEMA);
    message.success('已加载示例：设备借用申请');
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      replaceSchema(parseFormFile(await file.text()));
      message.success('表单已导入，可撤销此次替换');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '无法读取表单文件。');
    }
  };

  const handleDownload = () => {
    const file = new Blob([JSON.stringify(schema, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${schema.name.replace(/[<>:"/\\|?*]/g, '-').trim() || 'form'}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopy = () => {
    if (!navigator.clipboard) {
      message.warning('当前浏览器不支持剪贴板');
      return;
    }
    navigator.clipboard
      .writeText(JSON.stringify(schema, null, 2))
      .then(() => {
        message.success('DSL 已复制');
      })
      .catch(() => {
        message.error('复制失败，请选中 JSON 复制');
      });
  };

  const designerTab = (
    <DndContext sensors={sensors} collisionDetection={canvasCollision} onDragEnd={handleDragEnd}>
      <Space wrap className="history-actions">
        <Button
          size="small"
          title="Ctrl / ⌘ + Z"
          disabled={pastCount === 0}
          onClick={() => dispatch(undo())}
        >
          撤销
        </Button>
        <Button
          size="small"
          title="Ctrl + Y 或 ⌘ + Shift + Z"
          disabled={futureCount === 0}
          onClick={() => dispatch(redo())}
        >
          重做
        </Button>
        <Button
          type="text"
          danger
          size="small"
          disabled={
            fields.length === 0 &&
            rules.length === 0 &&
            details.id === DEFAULT_FORM_DETAILS.id &&
            details.name === DEFAULT_FORM_DETAILS.name &&
            !details.description
          }
          onClick={handleClear}
        >
          清空画布
        </Button>
      </Space>
      <div className="designer-grid">
        <aside className="designer-palette" aria-label="组件库">
          <Palette onAdd={handleAdd} />
        </aside>
        <section className="designer-canvas" aria-label="表单画布">
          <Canvas
            fields={fields}
            selectedId={selectedId}
            onSelect={(id) => {
              dispatch(select(id));
            }}
            onRemove={(id) => {
              dispatch(removeField(id));
            }}
            onDuplicate={(field, index) => {
              dispatch(insertField({ field: duplicateField(field, fields), index: index + 1 }));
            }}
            onMove={(from, to) => {
              dispatch(moveField({ from, to }));
            }}
          />
        </section>
        <aside className="designer-properties" aria-label="字段属性">
          <PropertyPanel
            field={selectedField}
            onChange={(patch) => {
              if (!selectedField) return;
              dispatch(updateField({ id: selectedField.id, patch }));
            }}
            validateName={(name) => {
              if (!isFieldName(name)) return '请输入有效的字段名';
              if (fields.some((field) => field.id !== selectedId && field.name === name)) {
                return '字段名已存在';
              }
              return undefined;
            }}
          />
        </aside>
      </div>
    </DndContext>
  );

  const previewTab =
    fields.length === 0 ? (
      <Card className="panel">
        <Empty description="添加字段后即可预览">
          <Button onClick={() => setActiveTab('designer')}>返回设计器</Button>
        </Empty>
      </Card>
    ) : (
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title={schema.name}>
            {schema.description && <p className="form-description">{schema.description}</p>}
            <FormRenderer
              schema={schema}
              onResult={(next) => setSubmission({ schema, result: next })}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="校验结果">
            {result ? (
              <>
                <Tag color={result.valid ? 'green' : 'red'}>
                  {result.valid ? '校验通过' : `${result.errors.length} 处不通过`}
                </Tag>
                {result.errors.length > 0 ? (
                  <ul className="error-list">
                    {result.errors.map((error) => (
                      <li key={`${error.field}-${error.message}`}>{error.message}</li>
                    ))}
                  </ul>
                ) : null}
                <pre className="json-block">{JSON.stringify(result.values, null, 2)}</pre>
              </>
            ) : (
              <Text type="secondary">提交预览表单后查看结果。</Text>
            )}
          </Card>
        </Col>
      </Row>
    );

  const dslTab = (
    <Card size="small" title="表单 DSL" extra={<Button onClick={handleCopy}>复制 JSON</Button>}>
      <pre className="json-block">{JSON.stringify(schema, null, 2)}</pre>
    </Card>
  );

  const flowDesignerTab = <EmbeddedFlowDesigner />;

  const templatesTab = (
    <TemplatesPage
      currentSchema={schema}
      onUse={(templateSchema) => {
        dispatch(
          replaceFields({
            fields: fromFormSchema(templateSchema),
            rules: templateSchema.rules ?? [],
          }),
        );
        setActiveTab('designer');
      }}
    />
  );

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">低代码工作台</span>
        </div>
      </header>

      <main className="app-content">
        <div className="workspace-heading">
          <div className="workspace-title">
            <h1>{schema.name}</h1>
            <div className="workspace-meta">
              <span>{fields.length} 个字段</span>
              <span className="status-divider" aria-hidden="true" />
              <span
                className={draftSaved ? 'draft-status' : 'draft-status is-unsaved'}
                role="status"
              >
                {draftSaved ? '已保存到本机' : '本地存储不可用：当前仅存内存，刷新会丢失'}
              </span>
            </div>
          </div>
          <Space wrap className="workspace-actions">
            <Button
              onClick={() => {
                detailsForm.setFieldsValue({
                  name: details.name,
                  description: details.description,
                });
                setEditingDetails(true);
              }}
            >
              表单设置
            </Button>
            <Button onClick={() => setHelpOpen(true)}>帮助</Button>
            <Button onClick={handleLoadExample}>加载示例</Button>
            <Button onClick={() => importInput.current?.click()}>导入 DSL</Button>
            <Button type="primary" onClick={handleDownload}>
              下载 DSL
            </Button>
          </Space>
          <input
            ref={importInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={handleImport}
          />
        </div>
        <Tabs
          className="workspace-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            { key: 'designer', label: '设计器', children: designerTab },
            {
              key: 'advanced-designer',
              label: '新版表单',
              children: (
                <iframe
                  title="新版表单设计器"
                  src="/form-designer/"
                  style={{
                    width: '100%',
                    height: 'calc(100vh - 220px)',
                    minHeight: 680,
                    border: 0,
                  }}
                />
              ),
            },
            { key: 'flow', label: '流程', children: flowDesignerTab },
            { key: 'preview', label: '预览', children: previewTab },
            { key: 'dsl', label: 'DSL', children: dslTab },
            { key: 'templates', label: '模板', children: templatesTab },
            { key: 'runtime', label: '运行页', children: <RuntimePage /> },
          ]}
        />
        <Modal
          title="表单设置"
          open={editingDetails}
          forceRender
          okText="保存"
          cancelText="取消"
          onCancel={() => setEditingDetails(false)}
          onOk={() => detailsForm.submit()}
        >
          <Form
            form={detailsForm}
            layout="vertical"
            onFinish={({ name, description }) => {
              dispatch(
                updateDetails({
                  ...details,
                  name: name.trim(),
                  description: description?.trim() || undefined,
                }),
              );
              setEditingDetails(false);
            }}
          >
            <Form.Item
              name="name"
              label="表单名称"
              rules={[{ required: true, whitespace: true, message: '请输入表单名称' }]}
            >
              <Input />
            </Form.Item>
            <Form.Item name="description" label="表单说明">
              <Input.TextArea rows={4} />
            </Form.Item>
          </Form>
        </Modal>
        <Modal title="新手引导" open={helpOpen} footer={null} onCancel={() => setHelpOpen(false)}>
          <Space direction="vertical" style={{ width: '100%' }}>
            <strong>1. 选模板</strong>
            <p>在「模板」选择请假、报销或设备借用；复制为自定义后可以改名并保存。</p>
            <strong>2. 调整表单</strong>
            <p>搜索组件并拖入画布，设置标题、必填和计算表达式；支持撤销、复制、DSL 下载与导入。</p>
            <strong>3. 使用数据库版</strong>
            <p>
              进入「新版表单」，选择身份并保存。在其中的「流程设计器」配置并发布，再到「应用运行」填报和处理待办，也可导出
              React 工程。
            </p>
            <strong>4. 查看原演示</strong>
            <p>原「预览」页可验证表单校验，「运行页」保留设备借用审批示例。</p>
          </Space>
        </Modal>
      </main>
    </>
  );
}
