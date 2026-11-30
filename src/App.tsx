import React, { useState } from 'react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Layout, Tabs } from 'antd';
import { store } from './store';
import { Toolbar } from './components/Toolbar';
import { ComponentPanel } from './components/ComponentPanel';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';

const { Sider, Content } = Layout;

// 这是于宏越给你的 IP 地址
const FLOW_DESIGNER_URL = 'http://10.101.217.231:5174';

export default function App() {
  // 用于切换“表单设计”和“流程设计”两个页签
  const [activeTab, setActiveTab] = useState('form');

  const items = [
    {
      key: 'form',
      label: '表单设计器',
      children: (
        <Layout style={{ height: '100%' }}>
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
      ),
    },
    {
      key: 'flow',
      label: '流程设计器',
      children: (
        // 👇 这里就是嵌入于宏越页面的 iframe
        <iframe
          src={FLOW_DESIGNER_URL}
          title="流程设计器"
          style={{ width: '100%', height: '100%', border: 'none' }}
          allow="clipboard-read; clipboard-write"
        />
      ),
    },
  ];

  return (
    <Provider store={store}>
      <DndProvider backend={HTML5Backend}>
        <Layout style={{ height: '100vh' }}>
          {/* 顶部工具栏 */}
          <Toolbar />

          {/* 切换标签栏 */}
          <div style={{ background: '#fff', padding: '0 24px', borderBottom: '1px solid #f0f0f0' }}>
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              items={items.map(({ key, label }) => ({ key, label }))}
              style={{ marginBottom: -1 }}
            />
          </div>

          {/* 内容展示区 */}
          <Content style={{ overflow: 'hidden' }}>
            {activeTab === 'form' ? items[0].children : items[1].children}
          </Content>
        </Layout>
      </DndProvider>
    </Provider>
  );
}
