import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/flow-designer/',
  plugins: [react()],
  // 和 apps/web 的 5173 错开：pnpm dev 会同时起三个服务
  server: {
    port: 5174,
    host: true,
    proxy: {
      '/api/debug': {
        target: process.env.DEMO_API_TARGET ?? 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/platform-api': {
        target: process.env.PLATFORM_API_TARGET ?? 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/platform-api/, ''),
      },
    },
  },
});
