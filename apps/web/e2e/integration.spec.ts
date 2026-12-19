import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

test.skip(!process.env.INTEGRATION_E2E, '需要迁移并初始化的独立 MySQL 测试库');

async function openDesigner(page: Page) {
  await page.addInitScript(() => localStorage.setItem('form_designer_username', 'admin'));
  await page.goto('/');
  await page.getByRole('tab', { name: '新版表单', exact: true }).click();
  const designer = page.frameLocator('iframe[title="新版表单设计器"]');
  await expect(designer.getByRole('heading', { name: '组件库' })).toBeVisible();
  return designer;
}

test('新版表单：主平台入口 → 保存到 MySQL → 回读 → 手机预览', async ({ page }) => {
  const designer = await openDesigner(page);
  await designer.getByText('单行文本', { exact: true }).first().click();
  const name = `整合表单-${randomUUID().slice(0, 8)}`;
  page.once('dialog', (dialog) => dialog.accept(name));
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/platform-api/api/forms') && response.request().method() === 'POST',
  );
  await designer.getByRole('button', { name: /保存$/ }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const form = await response.json();
  const read = await page.request.get(`/platform-api/api/forms/${form.id}`);
  expect(read.ok()).toBeTruthy();
  const stored = await read.json();
  expect(stored.name).toBe(name);
  expect(stored.dslJson.fields).toHaveLength(1);
  await designer.getByRole('button', { name: /回读$/ }).click();
  await expect(designer.getByText(`拉取成功！已恢复表单：${name}`, { exact: true })).toBeVisible();
  await designer.getByRole('button', { name: /预览$/ }).click();
  await expect(designer.getByRole('dialog')).toBeVisible();
  await designer.getByRole('button', { name: /移动端/ }).click();
  await expect(designer.getByRole('dialog')).toContainText('单行文本');
});

test('新版流程：表单桥接 → 数据库发布 → 从发布快照导出 React ZIP', async ({ page }) => {
  const designer = await openDesigner(page);
  await designer.getByText('单行文本', { exact: true }).first().click();
  await designer.getByRole('tab', { name: '流程设计器', exact: true }).click();
  const flow = designer.frameLocator('iframe[title="流程设计器"]');
  await expect(flow.getByRole('button', { name: '设计器表单', exact: true })).toBeVisible();
  const name = `数据库整合流程-${randomUUID().slice(0, 8)}`;
  const dsl = {
    id: `integration-${randomUUID().slice(0, 8)}`,
    name,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 'a', type: 'userTask', name: '审批', assignee: { source: 'user', value: 'u-1001' } },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'end' },
    ],
  };
  await flow
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'flow.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(dsl)),
    });
  // 重新进入流程页，主表单会再次传给流程设计器；无需手工绑定 JSON。
  await designer.getByRole('tab', { name: '表单设计器', exact: true }).click();
  await designer.getByRole('tab', { name: '流程设计器', exact: true }).click();
  await expect(flow.getByRole('button', { name: '设计器表单', exact: true })).toBeVisible();
  await expect(flow.locator('.react-flow__node')).toHaveCount(3);
  await flow.getByRole('button', { name: '发布', exact: true }).click();
  const published = page.waitForResponse(
    (response) =>
      response.url().endsWith('/platform-api/api/publish') &&
      response.request().method() === 'POST',
  );
  await flow.getByRole('button', { name: /确认发布/ }).click();
  const response = await published;
  expect(response.status()).toBe(201);
  const publication = await response.json();
  const current = await page.request.get(
    `/platform-api/api/publish/current?appKey=${encodeURIComponent(publication.appKey)}`,
  );
  expect(current.ok()).toBeTruthy();
  expect((await current.json()).formSnapshot.fields).toHaveLength(1);
  const zip = await page.request.post('/platform-api/api/codegen/export', {
    data: { appKey: publication.appKey },
  });
  expect(zip.status()).toBe(201);
  expect(zip.headers()['content-type']).toContain('application/zip');
  const body = await zip.body();
  expect(body.subarray(0, 2).toString()).toBe('PK');
  expect(createHash('sha256').update(body).digest('hex')).toBe(
    zip.headers()['x-export-zip-sha256'],
  );
  await designer.getByRole('tab', { name: '应用运行', exact: true }).click();
  await designer.getByRole('button', { name: `填报 ${name}`, exact: true }).click();
  await designer.getByRole('dialog').getByLabel('单行文本', { exact: true }).fill('刚发布的表单');
  const started = page.waitForResponse(
    (result) =>
      result.url().endsWith('/platform-api/api/instances') && result.request().method() === 'POST',
  );
  await designer.getByRole('button', { name: '发起申请', exact: true }).click();
  const startedResponse = await started;
  expect(startedResponse.status()).toBe(201);
  const instance = await startedResponse.json();
  expect(instance.flowDefId).toBe(publication.flowId);
  const todo = await page.request.get('/platform-api/api/my-todo?assignee=u-1001');
  const task = (await todo.json()).find(
    (item: { instanceId: number }) => item.instanceId === instance.id,
  );
  expect(task).toBeTruthy();
  await designer.getByRole('combobox', { name: '应用运行身份' }).click();
  await designer.locator('.ant-select-item-option').filter({ hasText: 'u-1001' }).click();
  const row = designer.locator(`tr[data-row-key="${task.id}"]`);
  await row.getByRole('button', { name: /同\s*意/ }).click();
  await expect(row).toHaveCount(0);
  const finished = await page.request.get(`/platform-api/api/instances/${instance.id}`);
  expect((await finished.json()).instance.status).toBe('COMPLETED');
});

test('数据库后端：发起幂等 → 待办 → 审批完成 → 持久化查询', async ({ request }) => {
  const headers = { 'x-user-id': 'u-1001' };
  const key = randomUUID();
  const body = { flowDefId: 1, formData: { days: 1, reason: '整合测试' }, clientMutationId: key };
  const first = await request.post('/platform-api/api/instances', { headers, data: body });
  expect(first.status()).toBe(201);
  const instance = await first.json();
  const duplicate = await request.post('/platform-api/api/instances', { headers, data: body });
  expect(duplicate.status()).toBe(201);
  expect((await duplicate.json()).id).toBe(instance.id);
  const todo = await request.get('/platform-api/api/my-todo?assignee=u-1001');
  const task = (await todo.json()).find(
    (item: { instanceId: number }) => item.instanceId === instance.id,
  );
  expect(task).toBeTruthy();
  const acted = await request.post(`/platform-api/api/tasks/${task.id}/act`, {
    headers,
    data: { action: 'APPROVED', clientMutationId: randomUUID() },
  });
  expect(acted.status()).toBe(201);
  const detail = await request.get(`/platform-api/api/instances/${instance.id}`);
  expect(detail.ok()).toBeTruthy();
  expect((await detail.json()).instance.status).toBe('COMPLETED');
});
