import { defineConfig, devices } from '@playwright/test';

/**
 * 端到端用例：只跑 apps/web 这一个应用（表单设计器 + 预览 + 待办）。
 * 流程设计器在 apps/flow-designer，单独跑一遍它的用例成本更高，先不做。
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // 显式绑 127.0.0.1：CI 上 localhost 可能先解析到 ::1，导致 Playwright 探活失败
    command: 'pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
