import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';

import 'antd/dist/reset.css';
import './styles.css';

import { App } from './App';
import { registerFieldMaterials } from './materials';
import { store } from './store';

// 物料注册进注册中心，渲染器 / 代码生成器以后都从这里查
registerFieldMaterials();

const container = document.getElementById('root');
if (!container) {
  throw new Error('找不到 #root 节点，检查 index.html');
}

createRoot(container).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>,
);
