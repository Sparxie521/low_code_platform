import { useMemo, useState } from 'react';
import {
  Button,
  Card,
  Col,
  ConfigProvider,
  Empty,
  Row,
  Tabs,
  Tag,
  Typography,
  App as AntApp,
} from 'antd';

import { useAppSelector } from './store/hooks';
import { toFormSchema } from './model/dsl';
import { FormRenderer } from './renderer/FormRenderer';
import type { ValidationResult } from './renderer/validate';
import { TodoPage } from './runtime/TodoPage';
import { ApprovalDemo } from './runtime/ApprovalDemo';

const { Text } = Typography;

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

/** 子应用地址 —— 与各自 vite.config.ts 端口对齐 */
const FORM_DESIGNER_URL =
  import.meta.env.VITE_FORM_DESIGNER_URL ?? 'http://localhost:5175';
const FLOW_DESIGNER_URL =
  import.meta.env.VITE_FLOW_DESIGNER_URL ?? 'http://localhost:5174';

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
  const fields = useAppSelector((state) => state.designer.fields);
  const rules = useAppSelector((state) => state.designer.rules);
  const details = useAppSelector((state) => state.designer.details);
  const schema = useMemo(() => toFormSchema(fields, rules, details), [fields, rules, details]);
  const [activeTab, setActiveTab] = useState('designer');
  const [submission, setSubmission] = useState<{
    schema: typeof schema;
    result: ValidationResult;
  } | null>(null);
  const result = submission?.schema === schema ? submission.result : null;

  /** 表单设计器 Tab —— iframe 嵌入独立的 apps/form-designer (port 5175) */
  const designerTab = (
    <div className="iframe-wrap">
      <div className="iframe-header">
        <span className="iframe-title">表单设计器（独立应用）</span>
        <a
          href={FORM_DESIGNER_URL}
          target="_blank"
          rel="noreferrer"
          className="iframe-link"
        >
          在新标签页打开 ↗
        </a>
      </div>
      <iframe
        src={FORM_DESIGNER_URL}
        title="表单设计器"
        className="form-designer-iframe"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );

  const previewTab =
    fields.length === 0 ? (
      <Card className="panel">
        <Empty description="当前表单暂无字段。设计器已切换为独立的表单设计器应用">
          <a href={FORM_DESIGNER_URL} target="_blank" rel="noreferrer">
            前往表单设计器
          </a>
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
    <Card size="small" title="表单 DSL">
      {fields.length === 0 ? (
        <Text type="secondary">当前表单暂无字段。请到表单设计器应用设计后再返回此页查看 DSL。</Text>
      ) : (
        <pre className="json-block">{JSON.stringify(schema, null, 2)}</pre>
      )}
    </Card>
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
          <div className="quick-links">
            <Button size="small" href={FORM_DESIGNER_URL} target="_blank" rel="noreferrer">
              🎨 表单设计器
            </Button>
            <Button size="small" href={FLOW_DESIGNER_URL} target="_blank" rel="noreferrer">
              🔀 流程设计器
            </Button>
          </div>
        </div>
      </header>

      <main className="app-content">
        <div className="workspace-heading">
          <div className="workspace-title">
            <h1>{schema.name}</h1>
            <div className="workspace-meta">
              <span>{fields.length} 个字段</span>
            </div>
          </div>
        </div>
        <Tabs
          className="workspace-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            { key: 'designer', label: '表单设计器', children: designerTab },
            { key: 'preview', label: '预览', children: previewTab },
            { key: 'dsl', label: 'DSL', children: dslTab },
            { key: 'todo', label: '待办', children: <TodoPage /> },
            { key: 'approval', label: '申请与审批', children: <ApprovalDemo /> },
          ]}
        />
      </main>
    </>
  );
}
