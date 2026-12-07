import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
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
      // 张馨悦的后端（内网 IP），改地址时这里和 VITE_API_BASE_URL 一起改
      '/api': {
        target: 'http://10.101.219.119:3000',
        changeOrigin: true,
      },
    },
  },
});
