import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout, Tabs, message } from 'antd';
import { useSelector } from 'react-redux';
import { store, type RootState, loadDraftFull } from './store';
import { loadFields } from './store/designerSlice';
import type { MaterialNode } from './types/designer';
import { Toolbar } from './components/Toolbar';
import { ComponentPanel } from './components/ComponentPanel';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';
import { acquireLock, heartbeatLock, releaseLock, getUserId, FORM_LOCK_ID } from './utils/collab';

const { Sider, Content } = Layout;
/** 流程设计器地址：环境变量优先，默认本地 5174 */
const FLOW_DESIGNER_URL = import.meta.env.VITE_FLOW_DESIGNER_URL ?? 'http://localhost:5174';
/** 传给流程设计器的后端地址（iframe 是跨 origin 的，必须完整 URL） */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://10.101.219.119:3000';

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

/** 流程设计器 iframe 子组件：postMessage 通信（契约由于宏越定义） */
function FlowDesignerTab() {
  const fields = useSelector((state: RootState) => state.designer.fields);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [flowReady, setFlowReady] = useState(false);

  /** 流程设计器的合法 origin（与 iframe src 同源），用于双向 origin 校验 */
  const flowOrigin = useMemo(() => new URL(FLOW_DESIGNER_URL).origin, []);

  const sendFields = useCallback(() => {
    // targetOrigin 限定流程设计器 origin，避免消息泄露给其他嵌入方
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'flow-designer:init',
        payload: { api: API_BASE_URL, fields: extractFormFields(fields) },
      },
      flowOrigin,
    );
  }, [fields, flowOrigin]);

  // 收到流程设计器的 ready 回执后立即同步一次字段（校验 origin，拒伪造消息）
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.origin !== flowOrigin) return;
      if (event.data?.type === 'flow-designer:ready') {
        setFlowReady(true);
        sendFields();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [sendFields, flowOrigin]);

  // 表单字段变化时增量推送
  useEffect(() => {
    if (flowReady) sendFields();
  }, [flowReady, sendFields]);

  return (
    <iframe
      ref={iframeRef}
      src={FLOW_DESIGNER_URL}
      title="流程设计器"
      style={{ width: '100%', height: '100%', border: 'none' }}
      allow="clipboard-read; clipboard-write"
      onLoad={sendFields}
    />
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('form');

  /** 启动时从 IndexedDB/localStorage 恢复草稿 */
  useEffect(() => {
    void loadDraftFull().then((draft) => {
      if (draft && draft.fields.length > 0) {
        store.dispatch(loadFields(draft.fields as MaterialNode[]));
      }
    });
  }, []);

  /** 编辑锁：进入获取 → 10 秒心跳 → 离开释放（V04，租约 30 秒） */
  useEffect(() => {
    const userId = getUserId();
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let disposed = false;

    void acquireLock(FORM_LOCK_ID, userId).then((result) => {
      if (disposed) return;
      if (result.ok) {
        // 拿到锁，10 秒一次心跳续 30 秒租约
        heartbeatTimer = setInterval(() => {
          void heartbeatLock(FORM_LOCK_ID, userId).then((hb) => {
            if (!hb.ok && hb.status !== 0) {
              console.warn('编辑锁心跳失败：', hb.status);
              // 失锁自愈：页面刷新时卸载阶段的迟到释放请求可能删掉了新锁，
              // 或租约被服务端回收 —— 直接重新获取，不打断编辑
              void acquireLock(FORM_LOCK_ID, userId).then((re) => {
                if (re.ok) console.info('编辑锁已重新获取');
              });
            }
          });
        }, 10000);
      } else if (result.status === 423) {
        message.warning('表单正被其他人编辑，你可以继续设计，保存前请与对方协调');
      } else if (result.status === 409) {
        message.warning('本地版本已过期，建议点击「回读表单」获取最新版本');
      }
      // status 0 = 网络不通，静默，等服务恢复后保存链路自会处理
    });

    const handlePageHide = () => {
      void releaseLock(FORM_LOCK_ID, userId);
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      disposed = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', handlePageHide);
      void releaseLock(FORM_LOCK_ID, userId);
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
