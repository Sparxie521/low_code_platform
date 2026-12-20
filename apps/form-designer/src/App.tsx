import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout, Tabs, message } from 'antd';
import { useSelector } from 'react-redux';
import { store, type RootState, loadDraftFull } from './store';
import { clearHistory, loadFields } from './store/designerSlice';
import type { MaterialNode } from './types/designer';
import { Toolbar } from './components/Toolbar';
import { ComponentPanel } from './components/ComponentPanel';
import { Canvas } from './components/Canvas';
import { ApplicationsPage } from './components/ApplicationsPage';
import { PropertyPanel } from './components/PropertyPanel';
import {
  acquireLock,
  heartbeatLock,
  releaseLock,
  getUsername,
  getLockToken,
  setCurrentLockToken,
} from './utils/collab';

const { Sider, Content } = Layout;
/** 流程设计器地址：环境变量优先，默认本地 5174 */
const FLOW_DESIGNER_URL = import.meta.env.VITE_FLOW_DESIGNER_URL ?? '/flow-designer/';
/** 传给流程设计器的后端地址（iframe 是跨 origin 的，必须完整 URL） */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';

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

/** 流程设计器 iframe 子组件：postMessage 通信（契约与流程设计器约定） */
function FlowDesignerTab() {
  const fields = useSelector((state: RootState) => state.designer.fields);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [flowReady, setFlowReady] = useState(false);

  /** 流程设计器的合法 origin（与 iframe src 同源），用于双向 origin 校验 */
  const flowOrigin = useMemo(() => new URL(FLOW_DESIGNER_URL, window.location.href).origin, []);
  const flowUrl = useMemo(() => {
    const url = new URL(FLOW_DESIGNER_URL, window.location.href);
    url.searchParams.set('api', API_BASE_URL);
    url.searchParams.set('user', getUsername() ?? 'u-1001');
    return url.href;
  }, []);

  const sendFields = useCallback(() => {
    // targetOrigin 限定流程设计器 origin，避免消息泄露给其他嵌入方
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'flow-designer:init',
        payload: {
          api: API_BASE_URL,
          user: getUsername() ?? 'u-1001',
          fields: extractFormFields(fields),
          form: { name: '设计器表单', fields },
        },
      },
      flowOrigin,
    );
  }, [fields, flowOrigin]);

  // 收到流程设计器的 ready 回执后立即同步一次字段（校验 origin，拒伪造消息）
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.origin !== flowOrigin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.type === 'flow-designer:ready') {
        setFlowReady(true);
      } else if (event.data?.type === 'flow-designer:published') {
        store.dispatch(clearHistory());
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [flowOrigin]);

  // 表单字段变化时增量推送
  useEffect(() => {
    if (flowReady) sendFields();
  }, [flowReady, sendFields]);

  return (
    <iframe
      ref={iframeRef}
      src={flowUrl}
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

  /**
   * 编辑锁：跟随 当前身份 + 当前表单 id（后端要求真实 username 和正整数 id）
   * 身份就绪且 formId 就绪（保存/回读/首次创建）→ 加锁 + 10 秒心跳；切换/卸载 → 释放旧锁
   */
  useEffect(() => {
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let currentLockId: number | null = null;
    let currentUser: string | null = null;
    let disposed = false;

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const releaseCurrent = () => {
      stopHeartbeat();
      if (currentLockId !== null && currentUser) {
        void releaseLock(currentLockId, currentUser, getLockToken());
        currentLockId = null;
        setCurrentLockToken(undefined);
      }
    };

    const startHeartbeat = (formId: number, user: string, token?: string) => {
      stopHeartbeat();
      heartbeatTimer = setInterval(() => {
        void heartbeatLock(formId, user, token).then((hb) => {
          if (!hb.ok && hb.status !== 0) {
            console.warn('编辑锁心跳失败：', hb.status);
            // 失锁自愈：token 失效/迟到释放删锁/租约被回收 —— 重新获取并更新 token
            void acquireLock(formId, user).then((re) => {
              if (re.ok && !disposed) {
                token = re.token;
                setCurrentLockToken(re.token);
                console.info('编辑锁已重新获取');
              }
            });
          }
        });
      }, 10000);
    };

    const syncLock = (user: string | null, formId: number | null) => {
      if (disposed) return;
      // 身份变化：释放旧锁重来
      if (user !== currentUser) {
        releaseCurrent();
        currentUser = user;
      }
      if (user === null || formId === null || formId === currentLockId) return;
      currentLockId = formId;
      void acquireLock(formId, user).then((result) => {
        if (disposed || currentLockId !== formId || currentUser !== user) return;
        if (result.ok) {
          setCurrentLockToken(result.token);
          startHeartbeat(formId, user, result.token); // leaseMs 60000，10 秒心跳
        } else if (result.status === 423) {
          message.warning('表单正被其他人编辑，你可以继续设计，保存前请与对方协调');
        } else if (result.status === 409) {
          message.warning('本地版本已过期，建议点击「回读表单」获取最新版本');
        }
        // status 0 = 网络不通，静默，等服务恢复后保存链路自会处理
      });
    };

    const syncFromStore = () => {
      const state = store.getState().designer;
      syncLock(getUsername(), state.formId);
    };
    syncFromStore();
    const unsubscribe = store.subscribe(syncFromStore);
    window.addEventListener('form-user-changed', syncFromStore);

    const handlePageHide = () => {
      releaseCurrent();
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      disposed = true;
      unsubscribe();
      window.removeEventListener('form-user-changed', syncFromStore);
      window.removeEventListener('pagehide', handlePageHide);
      releaseCurrent();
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
    { key: 'applications', label: '应用运行', children: <ApplicationsPage /> },
  ];

  return (
    <Provider store={store}>
      <DndProvider backend={HTML5Backend} context={window}>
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
          <Content style={{ overflow: 'auto' }}>
            {items.find((item) => item.key === activeTab)?.children}
          </Content>
        </Layout>
      </DndProvider>
    </Provider>
  );
}
