import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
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
      '/platform-api': {
        target: process.env.PLATFORM_API_TARGET ?? 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/platform-api/, ''),
      },
    },
  },
});
