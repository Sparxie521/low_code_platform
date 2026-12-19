import {
  ConfigProvider,
  Tabs,
  App as AntApp,
} from 'antd';

import { TodoPage } from './runtime/TodoPage';
import { ApprovalDemo } from './runtime/ApprovalDemo';
import { FormDesignerWidget } from '@lowcode/form-designer/widget';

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
        <Tabs
          className="workspace-tabs"
          defaultActiveKey="designer"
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
              key: 'approval',
              label: '申请与审批',
              children: <ApprovalDemo />,
            },
          ]}
        />
      </main>
    </>
  );
}
