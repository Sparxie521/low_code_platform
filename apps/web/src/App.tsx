import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Layout,
  Row,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';

import { Canvas } from './designer/Canvas';
import { Palette } from './designer/Palette';
import { PropertyPanel } from './designer/PropertyPanel';
import { FIELD_MATERIAL_MAP } from './materials';
import type { FieldMaterial } from './materials/types';
import { createField, fromFormSchema, toFormSchema } from './model/dsl';
import { DEVICE_BORROW_SCHEMA } from './model/examples';
import { clearDraft, saveDraft } from './model/storage';
import { FormRenderer } from './renderer/FormRenderer';
import type { ValidationResult } from './renderer/validate';
import { RuntimePage } from './runtime/RuntimePage';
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
  updateField,
} from './store/designerSlice';
import { useAppDispatch, useAppSelector } from './store/hooks';

const { Header, Content, Footer } = Layout;
const { Title, Paragraph, Text } = Typography;

export function App() {
  const dispatch = useAppDispatch();
  const fields = useAppSelector((state) => state.designer.fields);
  const rules = useAppSelector((state) => state.designer.rules);
  const selectedId = useAppSelector((state) => state.designer.selectedId);
  const schema = useMemo(() => toFormSchema(fields, rules), [fields, rules]);
  const [result, setResult] = useState<ValidationResult | null>(null);

  // 每次改动自动存草稿：刷新页面表单还在（D 的接口上线后换成后端保存）
  useEffect(() => {
    saveDraft(schema);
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
      const material = FIELD_MATERIAL_MAP[activeId.slice('palette:'.length)];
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

  // Ctrl+Z 撤销 / Ctrl+Y（或 Ctrl+Shift+Z）重做；焦点在输入框时不拦截
  useEffect(() => {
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
  }, [dispatch]);

  const handleAdd = (material: FieldMaterial) => {
    dispatch(addField(createField(material, fields)));
  };

  const handleClear = () => {
    dispatch(clearFields());
    clearDraft();
    setResult(null);
    message.success('画布已清空');
  };

  const handleLoadExample = () => {
    dispatch(
      replaceFields({
        fields: fromFormSchema(DEVICE_BORROW_SCHEMA),
        rules: DEVICE_BORROW_SCHEMA.rules ?? [],
      }),
    );
    setResult(null);
    message.success('已加载示例：设备借用申请');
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
        message.error('复制失败，手动选中复制吧');
      });
  };

  const designerTab = (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <Alert
        type="info"
        showIcon
        message="第 6 周：拖拽 + 属性面板 + 撤销重做"
        description="从左边把组件拖进画布（或点一下加到末尾）；选中字段后在右边改标题、字段名、必填、选项和范围。Ctrl+Z / Ctrl+Y 撤销重做，画布自动存本地。"
      />
      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col xs={24} md={6} lg={5}>
          <Palette onAdd={handleAdd} />
        </Col>
        <Col xs={24} md={11} lg={11}>
          <Canvas
            fields={fields}
            selectedId={selectedId}
            onSelect={(id) => {
              dispatch(select(id));
            }}
            onRemove={(id) => {
              dispatch(removeField(id));
            }}
            onMove={(from, to) => {
              dispatch(moveField({ from, to }));
            }}
          />
        </Col>
        <Col xs={24} md={7} lg={8}>
          <PropertyPanel
            field={selectedField}
            onChange={(patch) => {
              if (!selectedField) return;
              dispatch(updateField({ id: selectedField.id, patch }));
            }}
          />
        </Col>
      </Row>
    </DndContext>
  );

  const previewTab =
    fields.length === 0 ? (
      <Empty description="画布还是空的，先去「设计器」加几个字段，或点右上角「加载示例」" />
    ) : (
      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <Card size="small" title="预览（可以真的填）">
            <FormRenderer schema={schema} onResult={setResult} />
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
              <Text type="secondary">在上面填完点「提交」，这里显示校验结果和提交的 JSON。</Text>
            )}
          </Card>
        </Col>
      </Row>
    );

  const dslTab = (
    <Card size="small" title="表单 DSL" extra={<Button onClick={handleCopy}>复制</Button>}>
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        {schema.fields.length} 个字段 · schemaVersion: {schema.schemaVersion} · 字段结构以 A 的
        Schema v1 为准，这里先按草案输出
      </Paragraph>
      <pre className="json-block">{JSON.stringify(schema, null, 2)}</pre>
    </Card>
  );

  const flowDesignerTab = (
    <Card title="流程设计器" size="small">
      <Paragraph type="secondary">
        流程设计器使用独立工作区运行，避免在表单设计器中重复嵌套界面。
      </Paragraph>
      <Button
        type="primary"
        href="http://127.0.0.1:5174/?api=http%3A%2F%2F127.0.0.1%3A3000"
        target="_blank"
        rel="noreferrer"
      >
        打开流程设计器
      </Button>
    </Card>
  );

  return (
    <Layout className="app-shell">
      <Header className="app-header">
        <Space size="middle" align="center">
          <Title level={4} style={{ margin: 0 }}>
            低代码表单与流程设计器
          </Title>
          <Tag color="geekblue">v0.5.0 · 第 6 周</Tag>
          <Text type="secondary">{fields.length} 个字段</Text>
        </Space>
        <Space>
          <Button size="small" disabled={pastCount === 0} onClick={() => dispatch(undo())}>
            撤销
          </Button>
          <Button size="small" disabled={futureCount === 0} onClick={() => dispatch(redo())}>
            重做
          </Button>
          <Button size="small" onClick={handleLoadExample}>
            加载示例
          </Button>
          <Button danger size="small" disabled={fields.length === 0} onClick={handleClear}>
            清空画布
          </Button>
        </Space>
      </Header>

      <Content className="app-content">
        <Tabs
          defaultActiveKey="designer"
          items={[
            { key: 'designer', label: '设计器', children: designerTab },
            { key: 'flow', label: '流程', children: flowDesignerTab },
            { key: 'preview', label: '预览', children: previewTab },
            { key: 'dsl', label: 'DSL', children: dslTab },
            { key: 'runtime', label: '运行页', children: <RuntimePage /> },
          ]}
        />
      </Content>

      <Footer className="app-footer">软件设计与体系结构 · 2026 秋 · 低代码表单与流程设计器</Footer>
    </Layout>
  );
}
