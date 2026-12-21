import { expect, test } from '@playwright/test';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const legacy = {
  id: 84,
  name: '旧表单',
  revision: 3,
  dslJson: { fields: [{ id: 'g1', name: 'title', type: 'input', label: '有效副本' }] },
};

test.beforeEach(async ({ page }) => {
  // 在 localhost 上也模拟局域网 HTTP 浏览器，保留 getRandomValues。
  await page.addInitScript(() => {
    Object.defineProperty(crypto, 'randomUUID', { value: undefined });
    localStorage.setItem('form_designer_username', 'admin');
    localStorage.setItem('lowcode_guide_seen_v1', '1');
  });
  await page.route('**/platform-api/api/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/auth/session'))
      return route.fulfill({ json: { mode: 'demo', username: null } });
    if (url.endsWith('/lock')) return route.fulfill({ json: { token: 'lock84', leaseMs: 60000 } });
    if (url.endsWith('/forms')) return route.fulfill({ json: [legacy] });
    if (url.endsWith('/forms/84')) return route.fulfill({ json: legacy });
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '组件库' })).toBeVisible();
});

test('HTTP 手动保存已有表单，14 秒自动同步后仍可保存', async ({ page }) => {
  const save = page.getByRole('button', { name: /保存$/ });
  await page.getByRole('button', { name: /回读$/ }).click();
  await expect(page.getByText(/拉取成功/)).toBeVisible();
  await page.getByText('单行文本', { exact: true }).first().click();
  await page.route('**/api/forms/draft', (route) => route.fulfill({ json: { revision: 4 } }));
  const draft = await page.waitForRequest('**/api/forms/draft', { timeout: 20000 });
  expect(draft.postDataJSON()).toMatchObject({
    formId: 84,
    clientMutationId: expect.stringMatching(uuid),
  });
  await expect(save).not.toHaveClass(/ant-btn-loading/);
  const put = page.waitForRequest('**/api/forms/84');
  await save.click();
  const request = await put;
  expect(request.method()).toBe('PUT');
  expect(request.postDataJSON()).toMatchObject({
    baseRevision: 4,
    clientMutationId: expect.stringMatching(uuid),
  });
  expect(request.postDataJSON().dslJson.fields).toHaveLength(2);
  await expect(page.getByText(/保存成功！/)).toBeVisible();
});

test('HTTP 首次自动保存失败后恢复按钮并复用原请求重试', async ({ page }) => {
  const requests: unknown[] = [];
  await page.route('**/api/forms', async (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.abort('failed');
    return route.fulfill({ status: 201, json: { id: 85, revision: 1 } });
  });
  await page.getByText('单行文本', { exact: true }).first().click();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/待补传/)).toBeVisible();
  await expect(page.getByRole('button', { name: /保存$/ })).not.toHaveClass(/ant-btn-loading/);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/同步于/)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatchObject({ clientMutationId: expect.stringMatching(uuid) });
  expect(requests[1]).toEqual(requests[0]);
});

test('HTTP 使用请假申请模板生成表单与流程并显示在应用列表', async ({ page }) => {
  const tab = page.getByRole('tab', { name: '模板与帮助' });
  await tab.click();
  await page.route('**/api/flows/application-draft', async (route) => {
    const { name, flowDsl } = route.request().postDataJSON();
    await page.route('**/api/flows', (list) =>
      list.fulfill({ json: [{ id: 36, name, createdBy: 'admin', dslJson: flowDsl }] }),
    );
    await route.fulfill({ status: 201, json: { formId: 85, flowId: 36, formRevision: 1 } });
  });
  const create = page.waitForRequest('**/api/flows/application-draft');
  await page
    .locator('.template-card')
    .filter({ hasText: '请假申请' })
    .first()
    .getByRole('button', { name: /^使\s*用$/ })
    .click();
  const body = (await create).postDataJSON();
  expect(body.clientMutationId).toMatch(uuid);
  expect(body.flowDsl.id).toBe('template-app-' + body.clientMutationId);
  expect(body.formDsl.fields.length).toBeGreaterThan(0);
  await expect(page.locator('main').first()).toContainText('请假天数');
  await tab.click();
  await expect(page.getByRole('button', { name: '请假申请 #36' })).toBeVisible();
});

test('缺少 props 的表单在进入流程设计器前后都能回读', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const read = page.getByRole('button', { name: /回读$/ });
  const flow = page.getByRole('tab', { name: '流程设计器', exact: true });
  await read.click();
  await expect(page.getByText(/拉取成功/)).toBeVisible();
  await flow.click();
  const linked = page
    .frameLocator('iframe[title="流程设计器"]')
    .getByRole('button', { name: '设计器表单', exact: true });
  await expect(linked).toBeVisible();
  await page.getByRole('tab', { name: '表单设计器', exact: true }).click();
  const loaded = page.waitForResponse('**/api/forms/84');
  await read.click();
  await loaded;
  await flow.click();
  await expect(linked).toBeVisible();
  expect(errors).toEqual([]);
});
