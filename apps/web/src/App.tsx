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

import { Canvas } from './designer/Canvas';
import { Palette } from './designer/Palette';
import type { FieldMaterial } from './materials/types';
import { createField, fromFormSchema, toFormSchema } from './model/dsl';
import { DEVICE_BORROW_SCHEMA } from './model/examples';
import { clearDraft, saveDraft } from './model/storage';
import { FormRenderer } from './renderer/FormRenderer';
import type { ValidationResult } from './renderer/validate';
import { TodoPage } from './runtime/TodoPage';
import {
  addField,
  clearFields,
  moveField,
  removeField,
  replaceFields,
  select,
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
    <>
      <Alert
        type="info"
        showIcon
        message="第 2 周：6 个基础组件 + 预览渲染"
        description="点左边的组件加到画布，画布会自动存到浏览器本地（刷新还在）；右侧 DSL 就是给 A 的 Schema 和 D 的接口用的合同。"
      />
      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col xs={24} md={7} lg={6}>
          <Palette onAdd={handleAdd} />
        </Col>
        <Col xs={24} md={17} lg={18}>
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
            onToggleRequired={(id, required) => {
              dispatch(updateField({ id, patch: { required } }));
            }}
          />
        </Col>
      </Row>
    </>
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

  return (
    <Layout className="app-shell">
      <Header className="app-header">
        <Space size="middle" align="center">
          <Title level={4} style={{ margin: 0 }}>
            低代码表单与流程设计器
          </Title>
          <Tag color="geekblue">v0.4.0 · 第 4 周</Tag>
          <Text type="secondary">{fields.length} 个字段</Text>
        </Space>
        <Space>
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
            { key: 'preview', label: '预览', children: previewTab },
            { key: 'dsl', label: 'DSL', children: dslTab },
            { key: 'todo', label: '待办', children: <TodoPage /> },
          ]}
        />
      </Content>

      <Footer className="app-footer">软件设计与体系结构 · 2026 秋 · 低代码表单与流程设计器</Footer>
    </Layout>
  );
}
