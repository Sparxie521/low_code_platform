import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';

import 'antd/dist/reset.css';
import './styles.css';

import { App } from './App';
import { store } from './store';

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
