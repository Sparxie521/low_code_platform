import { Alert, Button, ConfigProvider, Space, Tabs, App as AntApp } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { TodoPage } from './runtime/TodoPage';
import { RuntimePage } from './runtime/RuntimePage';
import { FormDesignerWidget } from '@lowcode/form-designer/widget';
import { store as formDesignerStore } from '@lowcode/form-designer/store';
import type { MaterialNode } from '@lowcode/form-designer/types/designer';

import { AdminPage } from './admin/AdminPage';
import { HelpGuideModal, TemplatesHelpTab } from './templates/TemplatesHelpTab';

function toFlowFields(nodes: MaterialNode[]) {
  const result: Array<Record<string, unknown>> = [];
  const walk = (items: MaterialNode[]) => {
    for (const node of items) {
      if (node.type === 'group' || node.type === 'grid') {
        walk(node.children ?? []);
        continue;
      }
      result.push({
        name: node.name,
        label: node.label,
        type: node.type,
        required: node.required ?? node.props.required === true,
        ...(node.props.options ? { options: node.props.options } : {}),
        ...(node.rules ? { rules: node.rules } : {}),
      });
    }
  };
  walk(nodes);
  return result;
}

function FlowDesignerTab() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const nodes = useSyncExternalStore(
    formDesignerStore.subscribe,
    () => formDesignerStore.getState().designer.fields,
    () => [],
  );
  const fields = useMemo(() => toFlowFields(nodes), [nodes]);
  const sendConfig = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'flow-designer:init',
        payload: {
          api: import.meta.env.VITE_API_BASE_URL ?? '/platform-api',
          user: localStorage.getItem('form_designer_username') ?? 'u-1001',
          fields,
          form: { name: '设计器表单', fields: nodes },
        },
      },
      window.location.origin,
    );
  }, [fields, nodes]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.type === 'flow-designer:ready') {
        setReady(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (ready) sendConfig();
  }, [fields, ready, sendConfig]);

  return (
    <iframe
      ref={iframeRef}
      title="流程设计器"
      src="/flow-designer/"
      style={{ width: '100%', height: '100%', minHeight: 600, border: 0, background: '#fff' }}
      allow="clipboard-read; clipboard-write"
    />
  );
}

const theme = {
  token: {
    colorPrimary: '#2F54EB',
    colorInfo: '#2F54EB',
    colorSuccess: '#52C41A',
    colorWarning: '#FAAD14',
    colorError: '#FF4D4F',
    colorText: '#1F1F1F',
    colorTextSecondary: '#595959',
    colorBorder: '#D9D9D9',
    borderRadius: 6,
    fontFamily: '"PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif',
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
  const [activeTab, setActiveTab] = useState('designer');
  const [helpOpen, setHelpOpen] = useState(false);
  const [guideBanner, setGuideBanner] = useState<boolean>(() => {
    try {
      return !localStorage.getItem('lowcode_guide_seen_v1');
    } catch {
      return false;
    }
  });

  // R17：首次进入显示新手引导入口横幅（不遮挡操作）；「帮助」按钮随时可打开五步引导
  const dismissGuide = () => {
    try {
      localStorage.setItem('lowcode_guide_seen_v1', '1');
    } catch {
      // 忽略本地存储失败
    }
    setGuideBanner(false);
  };

  return (
    <>
      {/* 顶部品牌栏 —— 固定高度 */}
      <header className="app-header" style={{ flexShrink: 0 }}>
        <div className="header-inner">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">低代码工作台</span>
          <span style={{ color: '#999', fontSize: 12, marginLeft: 8 }}>
            表单设计 · 流程编排 · 审批演示
          </span>
          <Button size="small" style={{ marginLeft: 'auto' }} onClick={() => setHelpOpen(true)}>
            帮助
          </Button>
        </div>
      </header>

      {/* 主体 —— 占满剩余高度 */}
      <main
        className="app-content"
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          paddingBlock: 0,
        }}
      >
        {guideBanner ? (
          <Alert
            type="info"
            showIcon
            style={{ margin: '8px 12px 0', flexShrink: 0 }}
            message="第一次使用？可以看 5 步新手引导（约 20 分钟走完一次发起 → 审批 → 已办）"
            action={
              <Space size={6}>
                <Button
                  size="small"
                  type="primary"
                  onClick={() => {
                    setHelpOpen(true);
                    dismissGuide();
                  }}
                >
                  打开引导
                </Button>
                <Button size="small" onClick={dismissGuide}>
                  知道了
                </Button>
              </Space>
            }
          />
        ) : null}
        <Tabs
          className="workspace-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
          tabBarStyle={{ flexShrink: 0, marginBottom: 0 }}
          items={[
            {
              key: 'designer',
              label: '表单设计器',
              children: (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <FormDesignerWidget />
                </div>
              ),
            },
            {
              key: 'todo',
              label: '待办事项',
              children: <TodoPage />,
            },
            {
              key: 'flow',
              label: '流程设计器',
              children: <FlowDesignerTab />,
            },
            {
              key: 'approval',
              label: '申请与审批',
              children: <RuntimePage />,
            },
            {
              key: 'templates',
              label: '模板与帮助',
              children: <TemplatesHelpTab onTemplateUsed={() => setActiveTab('designer')} />,
            },
            {
              key: 'admin',
              label: '系统管理',
              children: <AdminPage />,
            },
          ]}
        />
      </main>
      <HelpGuideModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
