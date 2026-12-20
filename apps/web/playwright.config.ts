import { defineConfig, devices } from '@playwright/test';

/**
 * 端到端用例：web（表单设计器 / 预览 / 运行页）+ api（审批运行服务）。
 * 运行页要真的建实例、走审批，所以 e2e 必须同时起后端。
 *
 * 默认自动拉起本机服务；设置 E2E_BASE_URL 时改为连接已经启动的隔离环境，
 * 便于在独立端口/数据库上复测而不干扰现有开发服务。
 */
const externalBaseURL = process.env.E2E_BASE_URL?.trim();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: externalBaseURL || 'http://127.0.0.1:5173',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: externalBaseURL
    ? []
    : [
        ...(process.env.INTEGRATION_E2E
          ? [
              {
                command:
                  'pnpm --filter @lowcode/form-designer dev --host 127.0.0.1 --port 5175 --strictPort',
                cwd: '../..',
                url: 'http://127.0.0.1:5175/form-designer/',
                reuseExistingServer: !process.env.CI,
                timeout: 180_000,
              },
              {
                command: 'pnpm --filter @lowcode/server start:prod',
                cwd: '../..',
                url: 'http://127.0.0.1:3001/health',
                reuseExistingServer: !process.env.CI,
                timeout: 180_000,
              },
            ]
          : []),
        {
          // 显式绑 127.0.0.1：CI 上 localhost 可能先解析到 ::1，导致 Playwright 探活失败
          command: 'pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort',
          url: 'http://127.0.0.1:5173',
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          // 流程设计器（5174）也要被 e2e 覆盖：画布交互与帧率
          command: 'pnpm --filter @lowcode/flow-designer dev',
          cwd: '../..',
          url: 'http://127.0.0.1:5174',
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          command: 'pnpm --filter @lowcode/api dev',
          cwd: '../..',
          url: 'http://127.0.0.1:3000/api/health',
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
      ],
});
