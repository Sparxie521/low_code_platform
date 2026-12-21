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
    if (ready) return;
    void loadDraftFull().then((draft: { fields: unknown[] } | null) => {
      if (draft && draft.fields.length > 0) {
        store.dispatch(loadFields(draft.fields as never));
      }
      setReady(true);
    });
  }, [ready]);

  /**
   * R02：统一工作台（widget）里也要持有编辑锁。
   * 跟随 store 的 formId：首次保存创建表单后加锁 + 10 秒心跳；换表单/卸载释放旧锁。
   */
  useEffect(() => {
    let current: { id: number; user: string } | undefined;
    let disposed = false;
    let pending = Promise.resolve();

    // 切换身份时必须用原持有者和原 token 解锁，释放完成后再申请新锁。
    const syncLock = (heartbeat = false) => {
      const id = disposed ? null : store.getState().designer.formId;
      const user = getFormActor();
      const previous = current;
      const changed = (previous?.id ?? null) !== id || (!!previous && previous.user !== user);
      if (!changed && (!heartbeat || !previous)) return;
      const oldToken = getLockToken();
      if (changed) {
        setCurrentLockToken(undefined);
        current = id === null ? undefined : { id, user };
      }
      const next = current;
      pending = pending.then(async () => {
        if (changed && previous && oldToken) {
          await releaseLock(previous.id, previous.user, oldToken);
        }
        if (disposed || !next || current !== next) return;
        const token = getLockToken();
        if (token) {
          const hb = await heartbeatLock(next.id, next.user, token);
          if (hb.ok || hb.status === 0 || current !== next || getLockToken() !== token) return;
          setCurrentLockToken(undefined);
        }
        const result = await acquireLock(next.id, next.user);
        if (!result.ok || !result.token) return;
        if (current === next && !disposed) setCurrentLockToken(result.token);
        else if (!disposed) await releaseLock(next.id, next.user, result.token);
      });
    };

    const sync = () => syncLock();
    sync();
    const unsubscribe = store.subscribe(sync);
    const timer = setInterval(() => syncLock(true), 10000);
    window.addEventListener('form-user-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      disposed = true;
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener('form-user-changed', sync);
      window.removeEventListener('storage', sync);
      sync();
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
