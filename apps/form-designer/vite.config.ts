import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  // 独立构建产物由 nginx 挂在 /form-designer/ 下（见 apps/web/nginx.conf）；
  // 之前缺 base 导致产出的 /assets/* 找不到、/form-designer/ 白屏。
  base: '/form-designer/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
  server: {
    port: 5175,
    fs: {
      allow: ['..', '../..'],
    },
    proxy: {
      '/flow-designer': {
        target: process.env.FLOW_DESIGNER_TARGET ?? 'http://127.0.0.1:5174',
        changeOrigin: true,
        ws: true,
      },
      '/platform-api': {
        target: process.env.PLATFORM_API_TARGET ?? 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/platform-api/, ''),
      },
      // 后端 API —— 默认走本机开发服务器；部署后改为实际地址或配置 VITE_API_BASE_URL
      '/api': {
        target: process.env.DEMO_API_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
