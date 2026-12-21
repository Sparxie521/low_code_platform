import { expect, test } from '@playwright/test';

test.skip(!process.env.INTEGRATION_E2E, '需要独立的 MySQL 测试库');

for (const reviewers of [['u-1002'], ['u-2001', 'u-2002']]) {
  test('自搭表单发布并完成审批 ' + reviewers.join(' / '), async ({ page, request }) => {
    await page.goto('/');
    for (const name of ['单行文本', '多行文本', '数字输入', '日期范围']) {
      await page.getByRole('button', { name, exact: true }).click();
    }
    await page.getByRole('tab', { name: '申请与审批' }).click();
    await page.getByRole('tab', { name: '发起申请' }).click();
    await page.getByRole('button', { name: '用当前表单' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').click();
    for (const reviewer of reviewers) {
      await page.locator('.ant-select-item-option:visible').filter({ hasText: reviewer }).click();
    }
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: '创建并发布' }).click();
    await expect(dialog).toBeHidden();
    const card = page.locator('.ant-card').filter({ hasText: '填表发起' }).last();
    await card.getByLabel('单行文本', { exact: true }).fill('投影仪');
    await card.getByLabel('多行文本', { exact: true }).fill('设备演示');
    await card.getByRole('spinbutton').fill('10');
    await card.getByLabel('开始日期').fill('2026-12-21');
    await card.getByLabel('结束日期').fill('2026-12-30');
    const started = page.waitForResponse(
      (r) => r.url().endsWith('/api/instances') && r.request().method() === 'POST',
    );
    await card.getByRole('button', { name: '发起申请' }).click();
    const response = await started;
    expect(response.status()).toBe(201);
    const instance = await response.json();
    expect(Object.values(instance.formSnapshot)).toContain('投影仪');
    for (const reviewer of reviewers) {
      const headers = { 'x-user-id': reviewer };
      const todos = await request.get('/platform-api/api/my-todo?assignee=' + reviewer, {
        headers,
      });
      const item = (await todos.json()).find(
        (t: { instanceId: number }) => t.instanceId === instance.id,
      );
      expect(item).toBeTruthy();
      const act = await request.post(
        '/platform-api/api/tasks/' + (item.taskId ?? item.id) + '/act',
        {
          headers,
          data: { action: 'APPROVED' },
        },
      );
      expect(act.ok()).toBe(true);
    }
    const detail = await request.get('/platform-api/api/instances/' + instance.id);
    expect((await detail.json()).instance.status).toBe('COMPLETED');
  });
}
