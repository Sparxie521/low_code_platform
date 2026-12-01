import { useState, useMemo, useEffect } from 'react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout, Tabs } from 'antd';
import { useSelector } from 'react-redux';
import { store, type RootState, saveDraft } from './store';
import type { MaterialNode } from './types/designer';
import { Toolbar } from './components/Toolbar';
import { ComponentPanel } from './components/ComponentPanel';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';

const { Sider, Content } = Layout;
const FLOW_DESIGNER_URL = 'http://10.101.217.93:5174';
const API_BASE_URL = 'http://localhost:3000';

/** 从 MaterialNode 树中递归提取表单字段 {name, label}，跳过容器类型 */
function extractFormFields(nodes: MaterialNode[]): { name: string; label: string }[] {
  const result: { name: string; label: string }[] = [];
  const CONTAINER_TYPES = new Set(['group', 'grid']);

  const walk = (list: MaterialNode[]) => {
    for (const node of list) {
      if (CONTAINER_TYPES.has(node.type)) {
        if (node.children) walk(node.children);
      } else {
        result.push({ name: node.name, label: node.label });
      }
    }
  };

  walk(nodes);
  return result;
}

/** 流程设计器 iframe 子组件（用子组件才能用 useSelector） */
function FlowDesignerTab() {
  const fields = useSelector((state: RootState) => state.designer.fields);

  const iframeSrc = useMemo(() => {
    const formFields = extractFormFields(fields);
    const params = new URLSearchParams();
    params.set('api', API_BASE_URL);
    params.set('fields', JSON.stringify(formFields));
    return `${FLOW_DESIGNER_URL}?${params.toString()}`;
  }, [fields]);

  return (
    <iframe
      src={iframeSrc}
      title="流程设计器"
      style={{ width: '100%', height: '100%', border: 'none' }}
      allow="clipboard-read; clipboard-write"
    />
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('form');

  /** 自动保存草稿到 localStorage（debounce 300ms） */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = store.subscribe(() => {
      const fields = store.getState().designer.fields;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        saveDraft(fields);
      }, 300);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const items = [
    {
      key: 'form',
      label: '表单设计器',
      children: (
        <Layout style={{ height: '100%' }}>
          <Sider
            width={260}
            theme="light"
            style={{ borderRight: '1px solid #f0f0f0', overflowY: 'auto' }}
          >
            <ComponentPanel />
          </Sider>
          <Content style={{ padding: 16, background: '#f5f5f5', overflowY: 'auto' }}>
            <Canvas />
          </Content>
          <Sider
            width={300}
            theme="light"
            style={{ borderLeft: '1px solid #f0f0f0', overflowY: 'auto' }}
          >
            <PropertyPanel />
          </Sider>
        </Layout>
      ),
    },
    {
      key: 'flow',
      label: '流程设计器',
      children: <FlowDesignerTab />,
    },
  ];

  return (
    <Provider store={store}>
      <DndProvider backend={HTML5Backend}>
        <Layout style={{ height: '100vh' }}>
          {activeTab === 'form' && <Toolbar />}
          <div style={{ background: '#fff', padding: '0 24px', borderBottom: '1px solid #f0f0f0' }}>
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              items={items.map(({ key, label }) => ({ key, label }))}
              style={{ marginBottom: -1 }}
            />
          </div>
          <Content style={{ overflow: 'hidden' }}>
            {activeTab === 'form' ? items[0].children : items[1].children}
          </Content>
        </Layout>
      </DndProvider>
    </Provider>
  );
}
