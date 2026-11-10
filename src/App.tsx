import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout } from 'antd';
import { store } from './store';
import { Toolbar } from './components/Toolbar';
import { ComponentPanel } from './components/ComponentPanel';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';

const { Sider, Content } = Layout;

export default function App() {
  return (
    <Provider store={store}>
      <DndProvider backend={HTML5Backend}>
        <Layout style={{ height: '100vh' }}>
          <Toolbar />
          <Layout>
            <Sider width={260} theme="light" style={{ borderRight: '1px solid #f0f0f0', overflowY: 'auto' }}>
              <ComponentPanel />
            </Sider>
            <Content style={{ padding: 16, background: '#f5f5f5', overflowY: 'auto' }}>
              <Canvas />
            </Content>
            <Sider width={300} theme="light" style={{ borderLeft: '1px solid #f0f0f0', overflowY: 'auto' }}>
              <PropertyPanel />
            </Sider>
          </Layout>
        </Layout>
      </DndProvider>
    </Provider>
  );
}