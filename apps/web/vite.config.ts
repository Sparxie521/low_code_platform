import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // 第 1 周只引了 Ant Design，整包 600 kB 属于正常范围；
    // 真正要优化时再按路由做 dynamic import，不要为消警告提前拆包。
    chunkSizeWarningLimit: 1000,
  },
  server: {
    port: 5173,
    // 开发时把 /api 转给本机后端，避免前端写死地址、也避免跨域
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
