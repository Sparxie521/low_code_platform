import { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout } from 'antd';
import { store, loadDraftFull } from '@lowcode/form-designer/store';
import { loadFields } from '@lowcode/form-designer/store/designerSlice';
import { Toolbar } from '@lowcode/form-designer/components/Toolbar';
import { ComponentPanel } from '@lowcode/form-designer/components/ComponentPanel';
import { Canvas } from '@lowcode/form-designer/components/Canvas';
import { PropertyPanel } from '@lowcode/form-designer/components/PropertyPanel';
import {
  acquireLock,
  getFormActor,
  getLockToken,
  heartbeatLock,
  releaseLock,
  setCurrentLockToken,
} from './utils/collab';

const { Sider, Content } = Layout;

/**
 * 表单设计器可嵌入组件。
 * - 自带 Redux Provider + DndProvider，可直接 import 到任何 React 应用中渲染
 * - 不渲染外层框架（header、路由、流程设计器 Tab）——那些由宿主应用负责
 * - 首次挂载自动从 IndexedDB 恢复草稿
 *
 * 在 5173 主平台里这样用：
 *   import { FormDesignerWidget } from '@lowcode/form-designer/widget';
 *   <FormDesignerWidget />
 */
export function FormDesignerWidget() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadDraftFull().then((draft: { fields: unknown[] } | null) => {
      if (draft && draft.fields.length > 0) {
        store.dispatch(loadFields(draft.fields as never));
      }
      setReady(true);
    });
  }, []);

  /**
   * R02：统一工作台（widget）里也要持有编辑锁。
   * 跟随 store 的 formId：首次保存创建表单后加锁 + 10 秒心跳；换表单/卸载释放旧锁。
   */
  useEffect(() => {
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let currentLockId: number | null = null;
    let disposed = false;

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };
    const releaseCurrent = () => {
      stopHeartbeat();
      if (currentLockId !== null) {
        void releaseLock(currentLockId, getFormActor(), getLockToken());
        currentLockId = null;
        setCurrentLockToken(undefined);
      }
    };
    const startHeartbeat = (formId: number, user: string, token?: string) => {
      stopHeartbeat();
      heartbeatTimer = setInterval(() => {
        void heartbeatLock(formId, user, token).then((hb) => {
          if (!hb.ok && hb.status !== 0) {
            // 失锁自愈：重新获取并更新 token（租约被回收/服务重启等）
            void acquireLock(formId, user).then((re) => {
              if (re.ok && !disposed && currentLockId === formId) {
                token = re.token;
                setCurrentLockToken(re.token);
              }
            });
          }
        });
      }, 10000);
    };
    const syncLock = (formId: number | null) => {
      if (disposed) return;
      if (formId === null) {
        releaseCurrent();
        return;
      }
      if (formId === currentLockId) return;
      releaseCurrent();
      currentLockId = formId;
      const user = getFormActor();
      void acquireLock(formId, user).then((result) => {
        if (disposed || currentLockId !== formId) return;
        if (result.ok && result.token) {
          setCurrentLockToken(result.token);
          startHeartbeat(formId, user, result.token);
        }
      });
    };

    syncLock(store.getState().designer.formId);
    const unsubscribe = store.subscribe(() => syncLock(store.getState().designer.formId));
    return () => {
      disposed = true;
      unsubscribe();
      releaseCurrent();
    };
  }, []);

  if (!ready) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>正在加载表单设计器...</div>
    );
  }

  return (
    <Provider store={store}>
      {/* Keep one manager for this window across StrictMode effect replays and autosave renders. */}
      <DndProvider backend={HTML5Backend} context={window}>
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <Toolbar />
          <Layout style={{ flex: 1, minHeight: 0 }}>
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
        </div>
      </DndProvider>
    </Provider>
  );
}

export default FormDesignerWidget;
