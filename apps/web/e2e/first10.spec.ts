import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

test.skip(!process.env.INTEGRATION_E2E, '需要迁移并初始化的独立 MySQL 测试库');

const ADMIN = { 'x-user-id': 'admin' };
const PLATFORM = '/platform-api';

type FieldNode = {
  id: string;
  type: string;
  name: string;
  label: string;
  props?: Record<string, unknown>;
  children?: FieldNode[];
  required?: boolean;
  defaultValue?: unknown;
  rules?: unknown[];
};

async function expectStatus(
  response: { status(): number; text(): Promise<string> },
  status: number,
) {
  const body = await response.text();
  expect(response.status(), body.slice(0, 500)).toBe(status);
  return body ? JSON.parse(body) : null;
}

async function createForm(request: APIRequestContext, name: string, fields: FieldNode[]) {
  const response = await request.post(`${PLATFORM}/api/forms`, {
    headers: ADMIN,
    data: { name, dslJson: { fields }, clientMutationId: randomUUID() },
  });
  return (await expectStatus(response, 201)) as { id: number; revision: number };
}

async function createAdminUser(request: APIRequestContext) {
  const username = `first10_admin_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const response = await request.post(`${PLATFORM}/api/users`, {
    headers: ADMIN,
    data: { username, realName: '联调设计者', role: 'admin' },
  });
  return (await expectStatus(response, 201)) as { id: number; username: string };
}

async function createFlow(
  request: APIRequestContext,
  name: string,
  formRef: number,
  dslJson: Record<string, unknown>,
) {
  const response = await request.post(`${PLATFORM}/api/flows`, {
    headers: ADMIN,
    data: { name, formRef, dslJson, clientMutationId: randomUUID() },
  });
  return (await expectStatus(response, 201)) as { id: number; revision: number };
}

async function publishFlow(request: APIRequestContext, formId: number, flowId: number) {
  const response = await request.post(`${PLATFORM}/api/publish`, {
    headers: ADMIN,
    data: { formId, flowId },
  });
  return (await expectStatus(response, 201)) as {
    id: number;
    appKey: string;
    version: number;
    checksum: string;
  };
}

async function startInstance(
  request: APIRequestContext,
  flowDefId: number,
  actor: string,
  formData: Record<string, unknown>,
) {
  const response = await request.post(`${PLATFORM}/api/instances`, {
    headers: { 'x-user-id': actor },
    data: { flowDefId, formData, clientMutationId: randomUUID() },
  });
  return (await expectStatus(response, 201)) as { id: number; status: string };
}

async function getTodo(request: APIRequestContext, actor: string) {
  const response = await request.get(
    `${PLATFORM}/api/my-todo?assignee=${encodeURIComponent(actor)}`,
  );
  return (await expectStatus(response, 200)) as Array<{
    id: number;
    taskId?: number;
    instanceId: number;
    nodeId?: string;
  }>;
}

async function actTask(
  request: APIRequestContext,
  taskId: number,
  actor: string,
  action: 'APPROVED' | 'REJECTED',
  formData?: Record<string, unknown>,
  comment?: string,
) {
  const response = await request.post(`${PLATFORM}/api/tasks/${taskId}/act`, {
    headers: { 'x-user-id': actor },
    data: {
      action,
      ...(formData ? { formData } : {}),
      ...(comment ? { comment } : {}),
      clientMutationId: randomUUID(),
    },
  });
  return expectStatus(response, 201);
}

function minimalFlow() {
  return {
    id: 'flow-e2e-first10',
    version: 1,
    name: '前十个测试-最小调试流程',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'approve',
        type: 'userTask',
        name: '审批',
        assignee: { source: 'user', value: 'zhang' },
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'approve' },
      { from: 'approve', to: 'end' },
    ],
  };
}

async function getJson(request: APIRequestContext, path: string) {
  return expectStatus(await request.get(`${PLATFORM}${path}`), 200);
}

function collectLeafFields(fields: FieldNode[]): FieldNode[] {
  const result: FieldNode[] = [];
  for (const field of fields) {
    if (field.children?.length) result.push(...collectLeafFields(field.children));
    else result.push(field);
  }
  return result;
}

async function seedDesigner(
  page: Page,
  seed: {
    username?: string;
    fields: FieldNode[];
    formId: number;
    revision: number;
    name: string;
    description?: string;
  },
) {
  await page.addInitScript((value) => {
    const guard = '__first10_seeded__';
    if (!localStorage.getItem(guard)) {
      localStorage.setItem('form_designer_username', value.username ?? 'admin');
      localStorage.setItem(
        'form_designer_draft_v1',
        JSON.stringify({
          fields: value.fields,
          formId: value.formId,
          revision: value.revision,
          name: value.name,
          description: value.description ?? '',
        }),
      );
      localStorage.setItem(guard, '1');
    }
  }, seed);
}

async function openDesigner(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: '表单设计器', exact: true }).click();
  await expect(page.getByRole('heading', { name: '组件库' })).toBeVisible();
  await expect(page.getByRole('button', { name: '加载示例' })).toBeVisible();
}

function leafRows(page: Page) {
  return page.locator('[data-testid="canvas-field"]:not(:has([data-testid="canvas-field"]))');
}

function previewDialog(page: Page) {
  return page.getByRole('dialog').filter({ hasText: '表单预览' });
}

function previewField(page: Page, label: string) {
  return previewDialog(page).locator('.ant-form-item').filter({ hasText: label });
}

async function expectSubmitSuccess(page: Page) {
  await expect(page.getByText('校验通过，打开浏览器控制台查看值').last()).toBeVisible();
}

test('FT-01 表单布局与草稿保存', async ({ page, request }) => {
  const stamp = Date.now();
  const name = `FT-01 布局与草稿-${stamp}`;
  const fields: FieldNode[] = [
    {
      id: 'grid_main',
      type: 'grid',
      name: 'grid_main',
      label: '栅格布局',
      props: { columns: 2 },
      children: [
        {
          id: 'f_title',
          type: 'input',
          name: 'title',
          label: '标题',
          props: { placeholder: '请输入标题' },
        },
        {
          id: 'f_quantity',
          type: 'number',
          name: 'quantity',
          label: '数量',
          props: { min: 0, max: 100 },
        },
        {
          id: 'f_date',
          type: 'date',
          name: 'date',
          label: '日期',
          props: {},
        },
      ],
    },
  ];
  const form = await createForm(request, name, fields);
  await seedDesigner(page, {
    fields,
    formId: form.id,
    revision: form.revision,
    name,
  });
  const lockAcquired = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}/lock`) &&
      response.request().method() === 'POST',
  );
  await openDesigner(page);
  expect((await lockAcquired).status()).toBe(201);
  await expect(leafRows(page)).toHaveCount(3);

  const titleRow = page.locator('[data-field-id="f_title"]');
  await titleRow.click({ position: { x: 12, y: 8 } });
  const propertyPanel = page.locator('.ant-layout-sider').filter({ hasText: '属性配置' });
  const requiredItem = propertyPanel.locator('.ant-form-item').filter({ hasText: /必填/ });
  await requiredItem.locator('button[role="switch"]').click();
  await expect(requiredItem.locator('button[role="switch"]')).toHaveAttribute(
    'aria-checked',
    'true',
  );

  const quantityRow = page.locator('[data-field-id="f_quantity"]');
  await quantityRow.click({ position: { x: 12, y: 8 } });
  const defaultValueInput = propertyPanel
    .locator('.ant-form-item')
    .filter({ hasText: '初次加载时的值' })
    .locator('input');
  await defaultValueInput.fill('1');
  await defaultValueInput.blur();
  await expect(defaultValueInput).toHaveValue('1');

  // 复制标题 → 删除副本 → 撤销 → 重做，逐次核对叶子字段数。
  await titleRow.click({ position: { x: 12, y: 8 } });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(leafRows(page)).toHaveCount(4);
  await page.getByRole('button', { name: /删除/ }).click();
  await expect(leafRows(page)).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(leafRows(page)).toHaveCount(4);
  await page.keyboard.press('Control+y');
  await expect(leafRows(page)).toHaveCount(3);

  await page.getByRole('button', { name: /预览/ }).click();
  const dialog = previewDialog(page);
  await expect(dialog).toBeVisible();
  await expect(previewField(page, '数量').locator('input')).toHaveValue('1');
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expect(
    page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入标题' }),
  ).toBeVisible();
  await previewField(page, '标题').locator('input').fill('测试记录');
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expectSubmitSuccess(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}`) && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: /^save 保存$/ }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('保存成功！数据已存入数据库。')).toBeVisible();

  await page.reload({ waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '组件库' })).toBeVisible();
  await expect(leafRows(page)).toHaveCount(3);
  await page.getByRole('button', { name: /预览/ }).click();
  await expect(previewDialog(page)).toBeVisible();
  await expect(previewField(page, '数量').locator('input')).toHaveValue('1');
  await previewDialog(page).getByRole('button', { name: /验证/ }).click();
  await expect(
    page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入标题' }),
  ).toBeVisible();

  const storedResponse = await request.get(`${PLATFORM}/api/forms/${form.id}`);
  const stored = (await expectStatus(storedResponse, 200)) as {
    dslJson: { fields: FieldNode[] };
  };
  expect(stored.dslJson.fields[0]?.type).toBe('grid');
  expect(stored.dslJson.fields[0]?.props?.columns).toBe(2);
  const leaves = collectLeafFields(stored.dslJson.fields);
  expect(leaves.map((field) => field.label)).toEqual(['标题', '数量', '日期']);
  expect(leaves[0]?.required).toBe(true);
  expect(leaves[1]?.defaultValue).toBe(1);
});

test('FT-02 字段联动与手机预览', async ({ page, request }) => {
  const stamp = Date.now();
  const fields: FieldNode[] = [
    {
      id: 'f_title',
      type: 'input',
      name: 'title',
      label: '标题',
      props: {},
    },
    {
      id: 'f_quantity',
      type: 'number',
      name: 'quantity',
      label: '数量',
      props: { min: 0, max: 100 },
      defaultValue: 10,
    },
    {
      id: 'f_note',
      type: 'input',
      name: 'note',
      label: '说明',
      props: {},
      rules: [
        { triggerField: 'quantity', operator: '>', value: 10, action: 'show' },
        { triggerField: 'quantity', operator: '>', value: 10, action: 'required' },
      ],
    },
  ];
  const name = `FT-02 联动-${stamp}`;
  const form = await createForm(request, name, fields);
  await seedDesigner(page, {
    fields,
    formId: form.id,
    revision: form.revision,
    name,
  });
  await openDesigner(page);
  await page.getByRole('button', { name: /预览/ }).click();
  const dialog = previewDialog(page);
  await expect(dialog).toBeVisible();
  const quantity = previewField(page, '数量').locator('input');
  await expect(quantity).toHaveValue('10');
  await expect(previewField(page, '说明')).toHaveCount(0);
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expectSubmitSuccess(page);

  await quantity.fill('11');
  await quantity.blur();
  const noteItem = previewField(page, '说明');
  await expect(noteItem).toBeVisible();
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expect(
    page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入说明' }),
  ).toBeVisible();
  await noteItem.locator('input').fill('补充说明');
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expectSubmitSuccess(page);
  await quantity.fill('10');
  await quantity.blur();
  await expect(previewField(page, '说明')).toHaveCount(0);
  await dialog.getByRole('button', { name: /验证/ }).click();
  await expectSubmitSuccess(page);

  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await dialog.getByRole('button', { name: /移动端/ }).click();
    await expect(quantity).toHaveValue('10');
    await expect(previewField(page, '说明')).toHaveCount(0);
    await quantity.fill('11');
    await quantity.blur();
    await expect(previewField(page, '说明')).toBeVisible();
    await dialog.getByRole('button', { name: /验证/ }).click();
    await expect(
      page.locator('.ant-form-item-explain-error').filter({ hasText: '请输入说明' }),
    ).toBeVisible();
    await previewField(page, '说明').locator('input').fill(`移动端-${width}`);
    await dialog.getByRole('button', { name: /验证/ }).click();
    await expectSubmitSuccess(page);
    await quantity.fill('10');
    await quantity.blur();
    await expect(previewField(page, '说明')).toHaveCount(0);
    await dialog.getByRole('button', { name: /验证/ }).click();
    await expectSubmitSuccess(page);
  }
});

test('FT-03 源码与画布双向同步、诊断定位与当前表单回读', async ({ page, request }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const nameA = `FT-03 当前表单-${stamp}`;
  const fieldsA: FieldNode[] = [
    { id: 'f_before', type: 'input', name: 'before', label: '前置字段', props: {} },
    { id: 'f_jia', type: 'input', name: 'jia', label: '字段甲', props: {} },
  ];
  const formA = await createForm(request, nameA, fieldsA);
  const flow = await createFlow(request, `FT-03 流程-${stamp}`, formA.id, {
    id: `ft03-flow-${stamp}`,
    name: `FT-03 流程-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'a',
        type: 'userTask',
        name: '单人审批',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'end' },
    ],
  });
  const publication = await publishFlow(request, formA.id, flow.id);

  await seedDesigner(page, {
    fields: fieldsA,
    formId: formA.id,
    revision: formA.revision,
    name: nameA,
  });
  const lockAcquired = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${formA.id}/lock`) &&
      response.request().method() === 'POST',
  );
  await openDesigner(page);
  expect((await lockAcquired).status()).toBe(201);

  const openDsl = async () => {
    await page.getByRole('button', { name: /DSL 源码/ }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: '表单 DSL 源码编辑' });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  // 源码 → 画布：改名字段、移到首行并设为必填。
  let dslDialog = await openDsl();
  let textarea = dslDialog.locator('textarea');
  const parsed = JSON.parse(await textarea.inputValue()) as { fields: FieldNode[] };
  const jia = parsed.fields.find((field) => field.id === 'f_jia')!;
  parsed.fields = parsed.fields.filter((field) => field.id !== 'f_jia');
  jia.name = '字段乙';
  jia.label = '字段乙';
  jia.required = true;
  parsed.fields.unshift(jia);
  await textarea.fill(JSON.stringify(parsed, null, 2));
  await dslDialog.getByRole('button', { name: '应用到画布' }).click();
  await expect(dslDialog).toBeHidden();
  await expect(leafRows(page)).toHaveCount(2);
  await expect(leafRows(page).first()).toContainText('字段乙');
  await expect(leafRows(page).first()).toHaveAttribute('data-field-id', 'f_jia');

  // 画布 → 源码：通过属性面板改回原名并取消必填。
  const jiaRow = page.locator('[data-field-id="f_jia"]');
  await jiaRow.click({ position: { x: 12, y: 8 } });
  const propertyPanel = page.locator('.ant-layout-sider').filter({ hasText: '属性配置' });
  await propertyPanel
    .locator('.ant-form-item')
    .filter({ hasText: /字段标签/ })
    .locator('input')
    .fill('字段甲');
  await propertyPanel
    .locator('.ant-form-item')
    .filter({ hasText: /字段名/ })
    .locator('input')
    .fill('字段甲');
  const requiredSwitch = propertyPanel
    .locator('.ant-form-item')
    .filter({ hasText: /必填/ })
    .locator('button[role="switch"]');
  await requiredSwitch.click();
  await expect(requiredSwitch).toHaveAttribute('aria-checked', 'false');

  dslDialog = await openDsl();
  textarea = dslDialog.locator('textarea');
  const canvasToSource = JSON.parse(await textarea.inputValue()) as {
    fields: FieldNode[];
  };
  const jiaFromCanvas = canvasToSource.fields.find((field) => field.id === 'f_jia')!;
  expect(jiaFromCanvas.label).toBe('字段甲');
  expect(jiaFromCanvas.name).toBe('字段甲');
  expect(jiaFromCanvas.required).not.toBe(true);

  // 还原到第二行，保存后重开。
  canvasToSource.fields = canvasToSource.fields.filter((field) => field.id !== 'f_jia');
  canvasToSource.fields.splice(1, 0, jiaFromCanvas);
  await textarea.fill(JSON.stringify(canvasToSource, null, 2));
  await dslDialog.getByRole('button', { name: '应用到画布' }).click();
  await expect(dslDialog).toBeHidden();

  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${formA.id}`) && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: /^save 保存$/ }).click();
  expect((await saved).status()).toBe(200);
  const savedForm = (await (await request.get(`${PLATFORM}/api/forms/${formA.id}`)).json()) as {
    revision: number;
  };
  const revisionAfterValidSave = savedForm.revision;

  // 语法错误：诊断需有行列、路径、原因与建议，并可定位到源码。
  dslDialog = await openDsl();
  textarea = dslDialog.locator('textarea');
  const validText = await textarea.inputValue();
  const invalidText = validText.replace('"name": "字段甲"', '"name": "字段甲');
  expect(invalidText).not.toBe(validText);
  await textarea.fill(invalidText);
  await expect(dslDialog).toContainText('JSON 语法错误');
  await expect(dslDialog).toContainText('行');
  await expect(dslDialog).toContainText('列');
  await expect(dslDialog).toContainText('建议');
  await expect(dslDialog.locator('code', { hasText: '$' })).toBeVisible();
  await dslDialog.getByRole('button', { name: /定位到源码/ }).click();
  await expect(textarea).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dslDialog).toBeHidden();

  const requestsDuringInvalid: string[] = [];
  page.on('request', (request) => {
    if (
      (request.method() === 'PUT' && request.url().endsWith(`/api/forms/${formA.id}`)) ||
      (request.method() === 'POST' && request.url().endsWith('/api/forms/draft'))
    ) {
      requestsDuringInvalid.push(`${request.method()} ${request.url()}`);
    }
  });
  await page.getByRole('button', { name: /^save 保存$/ }).click();
  await expect(page.getByText('DSL 源码存在错误，请先修正或恢复有效画布后再保存')).toBeVisible();
  // 保存被拒时会自动打开源码面板，诊断和源码定位仍然保留。
  const invalidDialog = page.getByRole('dialog').filter({ hasText: '表单 DSL 源码编辑' });
  await expect(invalidDialog).toBeVisible();
  await expect(invalidDialog).toContainText('JSON 语法错误');
  await page.waitForTimeout(21_000);
  expect(requestsDuringInvalid).toEqual([]);
  const formDuringInvalid = (await (
    await request.get(`${PLATFORM}/api/forms/${formA.id}`)
  ).json()) as { revision: number };
  expect(formDuringInvalid.revision).toBe(revisionAfterValidSave);

  // 恢复有效画布后可以继续保存。
  await invalidDialog.getByRole('button', { name: '恢复有效画布' }).click();
  await expect(invalidDialog).not.toContainText('JSON 语法错误');
  await page.keyboard.press('Escape');
  await expect(invalidDialog).toBeHidden();
  const restored = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${formA.id}`) && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: /^save 保存$/ }).click();
  expect((await restored).status()).toBe(200);
  const restoredForm = (await (await request.get(`${PLATFORM}/api/forms/${formA.id}`)).json()) as {
    revision: number;
    dslJson: { fields: FieldNode[] };
  };
  expect(restoredForm.revision).toBeGreaterThan(revisionAfterValidSave);
  expect(restoredForm.dslJson.fields.map((field) => field.id)).toEqual(['f_before', 'f_jia']);
  expect(restoredForm.dslJson.fields[1]?.label).toBe('字段甲');
  expect(restoredForm.dslJson.fields[1]?.name).toBe('字段甲');
  expect(restoredForm.dslJson.fields[1]?.required).not.toBe(true);

  // 新建更晚的表单后再次回读，仍应只打开当前表单。
  const nameB = `FT-03 另一张表单-${stamp}`;
  await createForm(request, nameB, [
    { id: 'f_other', type: 'input', name: 'other', label: '其他表单字段', props: {} },
  ]);
  const readCurrent = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${formA.id}`) && response.request().method() === 'GET',
  );
  await page.getByRole('button', { name: /回读/ }).click();
  expect((await readCurrent).status()).toBe(200);
  await expect(page.getByText(`拉取成功！已恢复表单：${nameA}`)).toBeVisible();
  await expect(page.getByText('其他表单字段')).toHaveCount(0);
  await expect(leafRows(page).filter({ hasText: '字段甲' })).toHaveCount(1);

  const currentPublication = (await (
    await request.get(
      `${PLATFORM}/api/publish/current?appKey=${encodeURIComponent(publication.appKey)}`,
    )
  ).json()) as { id: number; checksum: string; formVersion: number };
  expect(currentPublication.id).toBe(publication.id);
  expect(currentPublication.checksum).toBe(publication.checksum);
  expect(currentPublication.formVersion).toBe(formA.revision);
});

test('FT-04 编辑锁失效与版本冲突保护', async ({ page, request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-04 编辑锁-${stamp}`, [
    { id: 'f_title', type: 'input', name: 'title', label: '标题', props: {} },
  ]);
  const secondDesigner = await createAdminUser(request);

  // 会话失效：同一持有人用不同 session 心跳必须被拒。
  const firstLockResponse = await request.post(`${PLATFORM}/api/forms/${form.id}/lock`, {
    headers: ADMIN,
    data: { sessionId: 'session-one' },
  });
  const firstLock = (await expectStatus(firstLockResponse, 201)) as { token: string };
  const sessionMismatch = await request.put(`${PLATFORM}/api/forms/${form.id}/lock`, {
    headers: ADMIN,
    data: { token: firstLock.token, sessionId: 'session-two' },
  });
  await expectStatus(sessionMismatch, 423);
  await expectStatus(
    await request.delete(`${PLATFORM}/api/forms/${form.id}/lock`, {
      headers: ADMIN,
      data: { token: firstLock.token },
    }),
    200,
  );

  const fields = [{ id: 'f_title', type: 'input', name: 'title', label: '标题', props: {} }];
  await seedDesigner(page, {
    fields,
    formId: form.id,
    revision: form.revision,
    name: `FT-04 编辑锁-${stamp}`,
  });
  const lockAcquired = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}/lock`) &&
      response.request().method() === 'POST',
  );
  await openDesigner(page);
  expect((await lockAcquired).status()).toBe(201);

  const lockStatus = (await (
    await request.get(`${PLATFORM}/api/locks/form/${form.id}`)
  ).json()) as { locked: boolean; ownerId?: string };
  expect(lockStatus.locked).toBe(true);
  expect(lockStatus.ownerId).toBe('admin');
  await expectStatus(
    await request.post(`${PLATFORM}/api/forms/${form.id}/lock`, {
      headers: { 'x-user-id': secondDesigner.username },
      data: {},
    }),
    409,
  );

  // 先修改本地字段，再由管理员强制解锁；紧随其后的保存应被 423 拒绝。
  const titleRow = page.locator('[data-field-id="f_title"]');
  await titleRow.click({ position: { x: 12, y: 8 } });
  const propertyPanel = page.locator('.ant-layout-sider').filter({ hasText: '属性配置' });
  await propertyPanel
    .locator('.ant-form-item')
    .filter({ hasText: /字段标签/ })
    .locator('input')
    .fill('标题（待保存）');
  await expectStatus(
    await request.post(`${PLATFORM}/api/locks/form/${form.id}/force-unlock`, {
      headers: ADMIN,
      data: { reason: 'FT-04 强解锁' },
    }),
    201,
  );
  const rejectedSave = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}`) && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: /^save 保存$/ }).click();
  expect((await rejectedSave).status()).toBe(423);
  await expect(page.getByText(/编辑锁已失效/)).toBeVisible();

  // 关闭当前编辑页，确保磁盘上的旧 revision 本地草稿保留，再用新的设计者会话复测版本冲突。
  const context = page.context();
  await page.waitForTimeout(400);
  await page.close();
  await expectStatus(
    await request.post(`${PLATFORM}/api/locks/form/${form.id}/force-unlock`, {
      headers: ADMIN,
      data: { reason: 'FT-04 版本冲突前清理锁' },
    }),
    201,
  );

  // 另一设计者取得新锁并推进版本；本地草稿仍是旧 revision。
  const secondLockResponse = await request.post(`${PLATFORM}/api/forms/${form.id}/lock`, {
    headers: { 'x-user-id': secondDesigner.username },
    data: {},
  });
  const secondLock = (await expectStatus(secondLockResponse, 201)) as { token: string };
  const updated = await request.put(`${PLATFORM}/api/forms/${form.id}`, {
    headers: { 'x-user-id': secondDesigner.username },
    data: {
      name: `FT-04 编辑锁-${stamp}`,
      dslJson: {
        fields: [
          {
            id: 'f_title',
            type: 'input',
            name: 'title',
            label: '标题（新版本）',
            props: {},
          },
        ],
      },
      baseRevision: form.revision,
      lockToken: secondLock.token,
      clientMutationId: randomUUID(),
    },
  });
  const updatedForm = (await expectStatus(updated, 200)) as { revision: number };
  expect(updatedForm.revision).toBe(2);
  // 用管理员强制解锁，避免给临时设计者留下 LOCK_RELEASE 审计、导致测试用户无法物理清理。
  await expectStatus(
    await request.post(`${PLATFORM}/api/locks/form/${form.id}/force-unlock`, {
      headers: ADMIN,
      data: { reason: 'FT-04 更新后清理锁' },
    }),
    201,
  );

  const stalePage = await context.newPage();
  const staleLock = stalePage.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}/lock`) &&
      response.request().method() === 'POST',
  );
  await openDesigner(stalePage);
  expect((await staleLock).status()).toBe(201);
  const conflictSave = stalePage.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/forms/${form.id}`) && response.request().method() === 'PUT',
  );
  await stalePage.getByRole('button', { name: /^save 保存$/ }).click();
  expect((await conflictSave).status()).toBe(409);
  await expect(stalePage.getByText(/本地版本已过期/)).toBeVisible();

  // 清理临时设计者，避免后续系统管理用例分页被测试用户挤占。
  const deletedUser = await request.delete(`${PLATFORM}/api/users/${secondDesigner.id}`, {
    headers: ADMIN,
  });
  const deleteBody = (await expectStatus(deletedUser, 200)) as { deleted?: boolean };
  expect(deleteBody.deleted).toBe(true);
});

test('FT-05 排他网关、默认出口与主站真实待办', async ({ page, request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-05 网关-${stamp}`, [
    { id: 'f_x', type: 'number', name: 'X', label: 'X', props: {} },
  ]);
  const flowDsl = {
    id: `ft05-flow-${stamp}`,
    name: `FT-05 网关-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'a',
        type: 'userTask',
        name: '审批A',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
      { id: 'gw', type: 'exclusiveGateway', name: 'X>10?' },
      {
        id: 'b',
        type: 'userTask',
        name: '审批B',
        assignee: { source: 'user', value: 'u-1002' },
        assignees: ['u-1002'],
      },
      {
        id: 'c',
        type: 'userTask',
        name: '审批C',
        assignee: { source: 'user', value: 'u-2001' },
        assignees: ['u-2001'],
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'gw' },
      { from: 'gw', to: 'b', condition: 'X > 10' },
      { from: 'gw', to: 'c', default: true },
      { from: 'b', to: 'end' },
      { from: 'c', to: 'end' },
    ],
  };
  const flow = await createFlow(request, flowDsl.name, form.id, flowDsl);
  await publishFlow(request, form.id, flow.id);

  const savedDefinition = (await getJson(request, `/api/flows/${flow.id}`)) as {
    dslJson: typeof flowDsl;
  };
  const gatewayEdges = savedDefinition.dslJson.edges.filter((edge) => edge.from === 'gw');
  expect(gatewayEdges.find((edge) => edge.to === 'b')?.condition).toBe('X > 10');
  expect(gatewayEdges.find((edge) => edge.to === 'c')?.default).toBe(true);

  const instances: Array<{ id: number; x: number }> = [];
  for (const x of [9, 10, 11]) {
    const instance = await startInstance(request, flow.id, 'u-4001', { X: x });
    instances.push({ id: instance.id, x });
  }

  const aTodos = await getTodo(request, 'u-1001');
  for (const instance of instances) {
    expect(aTodos.some((task) => task.instanceId === instance.id)).toBe(true);
    const task = aTodos.find((item) => item.instanceId === instance.id)!;
    await actTask(request, task.id ?? task.taskId!, 'u-1001', 'APPROVED');
  }

  const bTodos = await getTodo(request, 'u-1002');
  const cTodos = await getTodo(request, 'u-2001');
  for (const instance of instances) {
    const routeB = bTodos.some((task) => task.instanceId === instance.id);
    const routeC = cTodos.some((task) => task.instanceId === instance.id);
    if (instance.x > 10) {
      expect(routeB).toBe(true);
      expect(routeC).toBe(false);
    } else {
      expect(routeB).toBe(false);
      expect(routeC).toBe(true);
    }
  }

  // 主站「待办事项」读取真实 MySQL 待办，与 /api/my-todo 一致。
  await page.addInitScript(() => {
    localStorage.setItem('workspace_current_user', 'u-1002');
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '待办事项', exact: true }).click();
  await expect(
    page.locator('.ant-list-item').filter({ hasText: `实例 #${instances[2]!.id}` }),
  ).toBeVisible();
  await expect(
    page.locator('.ant-list-item').filter({ hasText: `实例 #${instances[0]!.id}` }),
  ).toHaveCount(0);

  for (const instance of instances) {
    const assignee = instance.x > 10 ? 'u-1002' : 'u-2001';
    const todo = await getTodo(request, assignee);
    const task = todo.find((item) => item.instanceId === instance.id)!;
    await actTask(request, task.id ?? task.taskId!, assignee, 'APPROVED');
    const detail = (await getJson(request, `/api/instances/${instance.id}`)) as {
      instance: { status: string };
      tasks: Array<{ status: string }>;
    };
    expect(detail.instance.status).toBe('COMPLETED');
    expect(detail.tasks.filter((item) => item.status === 'PENDING')).toHaveLength(0);
  }

  for (const actor of ['u-1002', 'u-2001']) {
    const remaining = await getTodo(request, actor);
    for (const instance of instances) {
      expect(remaining.some((task) => task.instanceId === instance.id)).toBe(false);
    }
  }
});

test('FT-06 审批节点字段只读、隐藏与越权拦截', async ({ request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-06 字段权限-${stamp}`, [
    { id: 'f1', type: 'input', name: 'f1', label: 'F1', props: {} },
    { id: 'f2', type: 'input', name: 'f2', label: 'F2', props: {} },
    { id: 'f3', type: 'input', name: 'f3', label: 'F3', props: {} },
  ]);
  const flowDsl = {
    id: `ft06-flow-${stamp}`,
    name: `FT-06 字段权限-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'a',
        type: 'userTask',
        name: '审批A',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
        fieldPermissions: [
          { field: 'f1', readonly: true },
          { field: 'f2', hidden: true },
          { field: 'f3', readonly: false },
        ],
      },
      {
        id: 'b',
        type: 'userTask',
        name: '审批B',
        assignee: { source: 'user', value: 'u-1002' },
        assignees: ['u-1002'],
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'end' },
    ],
  };
  const flow = await createFlow(request, flowDsl.name, form.id, flowDsl);
  await publishFlow(request, form.id, flow.id);
  const instance = await startInstance(request, flow.id, 'u-4001', {
    f1: '甲',
    f2: '乙',
    f3: '丙',
  });
  const aTodos = await getTodo(request, 'u-1001');
  const taskA = aTodos.find((task) => task.instanceId === instance.id)!;
  expect(taskA).toBeTruthy();
  expect((await getTodo(request, 'u-1002')).some((task) => task.instanceId === instance.id)).toBe(
    false,
  );

  const before = (await getJson(request, `/api/instances/${instance.id}`)) as {
    instance: { formSnapshot: Record<string, unknown>; currentNode: string };
    fieldPermissions: Array<{ field: string; hidden?: boolean; readonly?: boolean }>;
  };
  expect(before.instance.formSnapshot).toEqual({ f1: '甲', f3: '丙' });
  expect(before.fieldPermissions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: 'f1', readonly: true }),
      expect.objectContaining({ field: 'f2', hidden: true }),
      expect.objectContaining({ field: 'f3', readonly: false }),
    ]),
  );

  for (const change of [{ f1: '改甲' }, { f2: '改乙' }]) {
    const response = await request.post(`${PLATFORM}/api/tasks/${taskA.id}/act`, {
      headers: { 'x-user-id': 'u-1001' },
      data: {
        action: 'APPROVED',
        formData: { f1: '甲', f2: '乙', f3: '丙', ...change },
        comment: '越权尝试',
        clientMutationId: randomUUID(),
      },
    });
    const body = (await expectStatus(response, 403)) as {
      error: { code: string };
    };
    expect(body.error.code).toBe('FORBIDDEN');
  }

  // 越权请求未推进流程，A 任务仍在、B 尚未收到任务。
  expect((await getTodo(request, 'u-1001')).some((task) => task.instanceId === instance.id)).toBe(
    true,
  );
  expect((await getTodo(request, 'u-1002')).some((task) => task.instanceId === instance.id)).toBe(
    false,
  );

  await actTask(request, taskA.id, 'u-1001', 'APPROVED', {
    f1: '甲',
    f2: '乙',
    f3: '丁',
  });
  const after = (await getJson(request, `/api/instances/${instance.id}`)) as {
    instance: { formSnapshot: Record<string, unknown>; currentNode: string };
    tasks: Array<{ status: string }>;
  };
  expect(after.instance.currentNode).toBe('b');
  expect(after.instance.formSnapshot).toMatchObject({
    f1: '甲',
    f2: '乙',
    f3: '丁',
  });
  expect((await getTodo(request, 'u-1002')).some((task) => task.instanceId === instance.id)).toBe(
    true,
  );

  // 清理测试实例，避免遗留待办影响后续按身份判断空列表的用例。
  await expectStatus(
    await request.post(`${PLATFORM}/api/instances/${instance.id}/withdraw`, {
      headers: { 'x-user-id': 'u-4001' },
    }),
    201,
  );
});

test('FT-07 发布前拦截孤立节点与不可达节点', async ({ request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-07 发布校验-${stamp}`, [
    { id: 'f_x', type: 'number', name: 'X', label: 'X', props: {} },
  ]);
  const baseDsl = {
    id: `ft07-flow-${stamp}`,
    name: `FT-07 发布校验-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'a',
        type: 'userTask',
        name: '审批A',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'end' },
    ],
  };
  const flow = await createFlow(request, baseDsl.name, form.id, baseDsl);
  const initialPublication = await publishFlow(request, form.id, flow.id);

  const updateFlow = async (dslJson: Record<string, unknown>, baseRevision: number) => {
    const response = await request.put(`${PLATFORM}/api/flows/${flow.id}`, {
      headers: ADMIN,
      data: { dslJson, baseRevision, clientMutationId: randomUUID() },
    });
    return (await expectStatus(response, 200)) as { revision: number };
  };
  const publish = async () => {
    const response = await request.post(`${PLATFORM}/api/publish`, {
      headers: ADMIN,
      data: { formId: form.id, flowId: flow.id },
    });
    return response;
  };

  // 孤立节点：不接任何连线。
  const orphanDsl = {
    ...baseDsl,
    nodes: [
      ...baseDsl.nodes,
      {
        id: 'orphan',
        type: 'userTask',
        name: '孤立节点',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
    ],
  };
  const firstUpdate = await updateFlow(orphanDsl, flow.revision);
  const orphanPublish = await publish();
  const orphanError = (await expectStatus(orphanPublish, 422)) as {
    error: { code: string; details?: Array<{ keyword?: string }> };
  };
  expect(orphanError.error.code).toBe('INVALID_DSL');
  expect(orphanError.error.details?.map((detail) => detail.keyword)).toContain('unreachableNode');
  const publicationAfterOrphan = (await getJson(
    request,
    `/api/publish/current?appKey=${encodeURIComponent(initialPublication.appKey)}`,
  )) as { id: number; version: number };
  expect(publicationAfterOrphan.id).toBe(initialPublication.id);
  expect(publicationAfterOrphan.version).toBe(initialPublication.version);

  // 两个互连节点，但从开始节点不可达。
  const unreachableDsl = {
    ...baseDsl,
    nodes: [
      ...baseDsl.nodes,
      {
        id: 'x',
        type: 'userTask',
        name: '不可达X',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
      {
        id: 'y',
        type: 'userTask',
        name: '不可达Y',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
    ],
    edges: [...baseDsl.edges, { from: 'x', to: 'y' }],
  };
  const secondUpdate = await updateFlow(unreachableDsl, firstUpdate.revision);
  const unreachablePublish = await publish();
  const unreachableError = (await expectStatus(unreachablePublish, 422)) as {
    error: { details?: Array<{ keyword?: string }> };
  };
  expect(unreachableError.error.details?.map((detail) => detail.keyword)).toContain(
    'unreachableNode',
  );

  // 还原成合法配置后可以发布，且生成新版本。
  const restoreUpdate = await updateFlow(baseDsl, secondUpdate.revision);
  expect(restoreUpdate.revision).toBeGreaterThan(secondUpdate.revision);
  const restoredPublish = await publish();
  expect((await expectStatus(restoredPublish, 201)).version).toBeGreaterThan(
    initialPublication.version,
  );
});

test('FT-08 模拟调试与数据隔离', async ({ page, request }) => {
  const readCounts = async () => {
    const instances = await request.get('/api/instances');
    const todos = await request.get('/api/my-todo?assignee=zhang');
    expect(instances.ok()).toBe(true);
    expect(todos.ok()).toBe(true);
    return [
      ((await instances.json()) as unknown[]).length,
      ((await todos.json()) as unknown[]).length,
    ];
  };
  const before = await readCounts();
  await page.goto('/');
  await page.getByRole('tab', { name: '流程设计器', exact: true }).click();
  const flow = page.frameLocator('iframe[title="流程设计器"]');
  await flow
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'flow.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(minimalFlow()), 'utf8'),
    });
  await expect(flow.locator('.react-flow__node')).toHaveCount(3);
  await flow.getByRole('button', { name: '单步调试', exact: true }).click();
  const started = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/debug/instances') && response.request().method() === 'POST',
  );
  await flow.getByRole('button', { name: '发起调试' }).click();
  expect((await started).status()).toBe(201);
  await expect(flow.locator('.progress-summary')).toContainText('RUNNING');
  const acted = page.waitForResponse(
    (response) =>
      /\/api\/debug\/tasks\/[^/]+\/act$/.test(response.url()) &&
      response.request().method() === 'POST',
  );
  await flow.getByRole('button', { name: '同意（单步）' }).click();
  expect((await acted).status()).toBe(201);
  await expect(flow.locator('.progress-summary')).toContainText('COMPLETED');
  expect(await readCounts()).toEqual(before);
});

test('FT-09 驳回至发起人与上一审批节点', async ({ request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-09 驳回-${stamp}`, [
    { id: 'f_title', type: 'input', name: 'title', label: '标题', props: {} },
  ]);
  for (const target of ['initiator', 'previous'] as const) {
    const flowDsl = {
      id: `ft09-${target}-${stamp}`,
      name: `FT-09 驳回-${target}-${stamp}`,
      version: 1,
      nodes: [
        { id: 'start', type: 'start', name: '开始' },
        {
          id: 'a',
          type: 'userTask',
          name: '审批A',
          assignee: { source: 'user', value: 'u-1001' },
          assignees: ['u-1001'],
        },
        {
          id: 'b',
          type: 'userTask',
          name: '审批B',
          assignee: { source: 'user', value: 'u-1002' },
          assignees: ['u-1002'],
          reject: { enabled: true, target },
        },
        {
          id: 'c',
          type: 'userTask',
          name: '审批C',
          assignee: { source: 'user', value: 'u-3001' },
          assignees: ['u-3001'],
        },
        { id: 'end', type: 'end', name: '结束' },
      ],
      edges: [
        { from: 'start', to: 'a' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'end' },
      ],
    };
    const flow = await createFlow(request, flowDsl.name, form.id, flowDsl);
    await publishFlow(request, form.id, flow.id);
    const instance = await startInstance(request, flow.id, 'u-4001', {
      title: '驳回测试',
    });
    const aTasks = await getTodo(request, 'u-1001');
    const taskA = aTasks.find((task) => task.instanceId === instance.id)!;
    expect(taskA).toBeTruthy();
    await actTask(request, taskA.id, 'u-1001', 'APPROVED');
    const bTask = (await getTodo(request, 'u-1002')).find(
      (task) => task.instanceId === instance.id,
    )!;
    expect(bTask).toBeTruthy();
    const comment = target === 'initiator' ? '补充说明' : '重新核验';
    await actTask(request, bTask.id, 'u-1002', 'REJECTED', undefined, comment);

    const applicantTasks = (await getTodo(request, 'u-4001')).filter(
      (task) => task.instanceId === instance.id,
    );
    const aAgain = (await getTodo(request, 'u-1001')).filter(
      (task) => task.instanceId === instance.id,
    );
    const cTasks = (await getTodo(request, 'u-3001')).filter(
      (task) => task.instanceId === instance.id,
    );
    if (target === 'initiator') {
      expect(applicantTasks).toHaveLength(1);
      expect(aAgain).toHaveLength(0);
    } else {
      expect(applicantTasks).toHaveLength(0);
      expect(aAgain).toHaveLength(1);
      expect(aAgain[0]?.nodeId).toBe('a');
    }
    expect(cTasks).toHaveLength(0);
    expect((await getTodo(request, 'u-1002')).some((task) => task.instanceId === instance.id)).toBe(
      false,
    );

    const detail = (await getJson(request, `/api/instances/${instance.id}`)) as {
      instance: { status: string; currentNode: string };
      tasks: Array<{ id: number; status: string }>;
      logs: Array<{
        actorId: string;
        action: string;
        detail?: { action?: string; comment?: string };
      }>;
    };
    expect(detail.instance.status).toBe('RUNNING');
    expect(detail.tasks.find((task) => task.id === bTask.id)?.status).toBe('REJECTED');
    expect(
      detail.logs.some(
        (log) =>
          log.actorId === 'u-1002' &&
          log.action === 'TASK_APPROVAL' &&
          log.detail?.action === 'REJECTED' &&
          log.detail?.comment === comment,
      ),
    ).toBe(true);

    // 驳回产生的待办只用于本用例断言；结束前由发起人撤销，避免污染后续用例。
    await expectStatus(
      await request.post(`${PLATFORM}/api/instances/${instance.id}/withdraw`, {
        headers: { 'x-user-id': 'u-4001' },
      }),
      201,
    );
  }
});

test('FT-10 申请撤销与任务终止', async ({ request }) => {
  const stamp = Date.now();
  const form = await createForm(request, `FT-10 撤销-${stamp}`, [
    { id: 'f_title', type: 'input', name: 'title', label: '标题', props: {} },
  ]);
  const flowDsl = {
    id: `ft10-${stamp}`,
    name: `FT-10 撤销-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'a',
        type: 'userTask',
        name: '审批A',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      },
      {
        id: 'b',
        type: 'userTask',
        name: '审批B',
        assignee: { source: 'user', value: 'u-1002' },
        assignees: ['u-1002'],
      },
      {
        id: 'c',
        type: 'userTask',
        name: '审批C',
        assignee: { source: 'user', value: 'u-3001' },
        assignees: ['u-3001'],
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'end' },
    ],
  };
  const flow = await createFlow(request, flowDsl.name, form.id, flowDsl);
  await publishFlow(request, form.id, flow.id);
  const instance = await startInstance(request, flow.id, 'u-4001', {
    title: '撤销测试',
  });
  const taskA = (await getTodo(request, 'u-1001')).find((task) => task.instanceId === instance.id)!;
  await actTask(request, taskA.id, 'u-1001', 'APPROVED');
  const bTask = (await getTodo(request, 'u-1002')).find((task) => task.instanceId === instance.id)!;
  expect(bTask).toBeTruthy();

  const withdrawn = await request.post(`${PLATFORM}/api/instances/${instance.id}/withdraw`, {
    headers: { 'x-user-id': 'u-4001' },
  });
  const withdrawBody = (await expectStatus(withdrawn, 201)) as { status: string };
  expect(withdrawBody.status).toBe('WITHDRAWN');

  const staleAction = await request.post(`${PLATFORM}/api/tasks/${bTask.id}/act`, {
    headers: { 'x-user-id': 'u-1002' },
    data: { action: 'APPROVED', clientMutationId: randomUUID() },
  });
  const staleError = (await expectStatus(staleAction, 409)) as {
    error: { code: string };
  };
  expect(staleError.error.code).toBe('TASK_ALREADY_COMPLETED');

  for (const actor of ['u-1001', 'u-1002', 'u-3001']) {
    expect((await getTodo(request, actor)).some((task) => task.instanceId === instance.id)).toBe(
      false,
    );
  }
  const detail = (await getJson(request, `/api/instances/${instance.id}`)) as {
    instance: { status: string; currentNode: string | null };
    tasks: Array<{ status: string }>;
    logs: Array<{ actorId: string; action: string }>;
  };
  expect(detail.instance.status).toBe('WITHDRAWN');
  expect(detail.instance.currentNode).toBeNull();
  expect(detail.tasks.filter((task) => task.status === 'PENDING')).toHaveLength(0);
  expect(
    detail.logs.some((log) => log.actorId === 'u-1001' && log.action === 'TASK_APPROVAL'),
  ).toBe(true);
  expect(
    detail.logs.some((log) => log.actorId === 'u-4001' && log.action === 'INSTANCE_WITHDRAWN'),
  ).toBe(true);
});
