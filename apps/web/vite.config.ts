import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@lowcode/materials': fileURLToPath(new URL('../../packages/materials/src', import.meta.url)),
      '@lowcode/dsl-schema': fileURLToPath(
        new URL('../../packages/dsl-schema/src', import.meta.url),
      ),
      '@lowcode/expression': fileURLToPath(
        new URL('../../packages/expression/src', import.meta.url),
      ),
      '@lowcode/form-designer': fileURLToPath(
        new URL('../../apps/form-designer/src', import.meta.url),
      ),
    },
  },
  build: {
    // 只引了 Ant Design，整包 600 kB 属于正常范围；
    // 真正要优化时再按路由做 dynamic import，不要为消警告提前拆包。
    chunkSizeWarningLimit: 1000,
  },
  server: {
    port: 5173,
    // LAN/classroom demo: listen on all interfaces (remote only hits 5173; /flow-designer and /platform-api are proxied on this machine)
    host: true,
    // Playwright 会在 e2e 下生成临时文件；Windows 下被 Vite 监听会偶发 EBUSY。
    watch: {
      ignored: ['**/e2e/**', '**/test-results/**', '**/playwright-report/**'],
    },
    fs: {
      // 允许 import 仓库里其他 workspace 包的源码
      allow: ['..', '../..'],
    },
    // 开发时把 /api 转给本机后端，避免前端写死地址、也避免跨域
    proxy: {
      '/form-designer': {
        target: process.env.FORM_DESIGNER_TARGET ?? 'http://127.0.0.1:5175',
        changeOrigin: true,
        ws: true,
      },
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
      '/api': {
        target: process.env.DEMO_API_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
