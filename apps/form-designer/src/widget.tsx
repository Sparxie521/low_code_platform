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

  if (!ready) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>
        正在加载表单设计器...
      </div>
    );
  }

  return (
    <Provider store={store}>
      <DndProvider backend={HTML5Backend}>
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
