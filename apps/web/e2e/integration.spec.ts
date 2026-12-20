import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

test.skip(!process.env.INTEGRATION_E2E, '需要迁移并初始化的独立 MySQL 测试库');

async function openDesigner(page: Page, standalone = false) {
  await page.addInitScript(() => localStorage.setItem('form_designer_username', 'admin'));
  await page.goto(
    standalone ? (process.env.FORM_DESIGNER_URL ?? 'http://127.0.0.1:5175/form-designer/') : '/',
  );
  if (!standalone) await page.getByRole('tab', { name: '表单设计器', exact: true }).click();
  await expect(page.getByRole('heading', { name: '组件库' })).toBeVisible();
  return page;
}

test('新版表单：主平台入口 → 保存到 MySQL → 回读 → 手机预览', async ({ page }) => {
  const designer = await openDesigner(page);
  await designer.getByText('单行文本', { exact: true }).first().click();
  const name = `整合表单-${randomUUID().slice(0, 8)}`;
  // 当前命名入口是「表单设置」弹窗，保存不再弹出原生 prompt
  await designer.getByTitle('表单名称 / 说明').click();
  const settings = designer.getByRole('dialog', { name: '表单设置' });
  await expect(settings).toBeVisible();
  await settings.getByLabel('表单名称').fill(name);
  await settings.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(settings).toBeHidden();
  // 只匹配本次保存请求：避开 ensureFormId 静默创建的「未命名表单」
  const saved = page.waitForResponse((response) => {
    if (!response.url().endsWith('/platform-api/api/forms')) return false;
    if (response.request().method() !== 'POST') return false;
    try {
      return (response.request().postDataJSON() as { name?: string } | null)?.name === name;
    } catch {
      return false;
    }
  });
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
  const designer = await openDesigner(page, true);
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

test('运行页（MySQL）：发起 → 审批 → 查看已办', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '申请与审批', exact: true }).click();
  await expect(page.getByText('运行数据源')).toBeVisible();

  // 切到申请人 u-4001
  const identity = page
    .locator('.ant-card')
    .filter({ hasText: '当前身份' })
    .locator('.ant-select')
    .first();
  const pickUser = async (username: string) => {
    await identity.click();
    const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
    await expect(dropdown).toBeVisible();
    await dropdown.locator('.ant-select-item-option').filter({ hasText: username }).first().click();
    await expect(dropdown).toBeHidden();
  };
  await pickUser('u-4001');

  await page.getByRole('tab', { name: '发起申请' }).click();
  const applyCard = page.locator('.ant-card').filter({ hasText: '填表发起' }).last();
  // 库里可能已有别的流程（其他用例创建的），显式选「请假审批（示例）」
  await applyCard.locator('.ant-select').first().click();
  const flowDropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await expect(flowDropdown).toBeVisible();
  await page.keyboard.type('请假审批');
  await flowDropdown
    .locator('.ant-select-item-option')
    .filter({ hasText: '请假审批（示例）' })
    .first()
    .click();
  await expect(flowDropdown).toBeHidden();
  await applyCard
    .locator('.ant-form-item')
    .filter({ hasText: '请假天数' })
    .locator('input')
    .fill('2');
  await applyCard
    .locator('.ant-form-item')
    .filter({ hasText: '请假原因' })
    .locator('textarea')
    .fill('整合验收');
  const started = page.waitForResponse(
    (response) =>
      response.url().endsWith('/platform-api/api/instances') &&
      response.request().method() === 'POST',
  );
  await applyCard.getByRole('button', { name: '发起申请' }).click();
  const startedResponse = await started;
  expect(startedResponse.status()).toBe(201);
  const instance = (await startedResponse.json()) as { id: number };
  console.info(`[mysql-acceptance] instanceId=${instance.id}`);

  const drawer = page.locator('.ant-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(`实例 #${instance.id}`).first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(400);

  // 切到审批人 u-1001：待办 → 处理 → 同意
  await pickUser('u-1001');
  await page.getByRole('tab', { name: /^待办[（(]/ }).click();
  const row = page
    .locator('.ant-list-item')
    .filter({ hasText: `实例 #${instance.id}` })
    .first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /处\s*理/ }).click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('审批记录').first()).toBeVisible();
  await drawer.getByPlaceholder('审批意见 / 转交原因（可空）').fill('页面审批通过');
  const acted = page.waitForResponse(
    (response) =>
      response.url().includes('/platform-api/api/tasks/') &&
      response.url().endsWith('/act') &&
      response.request().method() === 'POST',
  );
  await drawer.getByRole('button', { name: /同\s*意/ }).click();
  expect((await acted).status()).toBe(201);

  // 已办：本人审批出现在 u-1001 的列表里
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('tab', { name: /^已办[（(]/ }).click();
  const doneRow = page
    .locator('.ant-list-item')
    .filter({ hasText: `实例 #${instance.id}` })
    .first();
  await expect(doneRow).toBeVisible();
  await expect(doneRow).toContainText('已同意');
  await expect(doneRow).toContainText('页面审批通过');

  // 详情实例已完成
  const detail = await page.request.get(`/platform-api/api/instances/${instance.id}`);
  expect(((await detail.json()) as { instance: { status: string } }).instance.status).toBe(
    'COMPLETED',
  );
});

test('H06：已处理任务再次审批返回 TASK_ALREADY_COMPLETED；页面动作名 approve 兼容', async ({
  request,
}) => {
  const applicant = { 'x-user-id': 'u-4001' };
  const approver = { 'x-user-id': 'u-1001' };
  const startInstance = async (reason: string) => {
    const res = await request.post('/platform-api/api/instances', {
      headers: applicant,
      data: { flowDefId: 1, formData: { days: 1, reason }, clientMutationId: randomUUID() },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };
  const findTask = async (instanceId: number) => {
    const todo = (await (
      await request.get('/platform-api/api/my-todo?assignee=u-1001')
    ).json()) as { id: number; instanceId: number }[];
    const task = todo.find((item) => item.instanceId === instanceId);
    expect(task).toBeTruthy();
    return task!;
  };

  // ① 运行页同款动作名（小写 approve）被接受
  const inst = await startInstance('H06 复测-小写动作');
  const task = await findTask(inst.id);
  const first = await request.post(`/platform-api/api/tasks/${task.id}/act`, {
    headers: approver,
    data: { action: 'approve', clientMutationId: randomUUID() },
  });
  expect(first.status()).toBe(201);
  const detail = (await (await request.get(`/platform-api/api/instances/${inst.id}`)).json()) as {
    instance: { status: string };
  };
  expect(detail.instance.status).toBe('COMPLETED');

  // ② 已处理任务再次提交：409 TASK_ALREADY_COMPLETED（不是 INSTANCE_NOT_RUNNING）
  const again = await request.post(`/platform-api/api/tasks/${task.id}/act`, {
    headers: approver,
    data: { action: 'APPROVED', clientMutationId: randomUUID() },
  });
  expect(again.status()).toBe(409);
  const errorBody = (await again.json()) as { error?: { code?: string; message?: string } };
  expect(errorBody.error?.code).toBe('TASK_ALREADY_COMPLETED');
});

test('字段权限与审批意见：只读/隐藏拒改 403、可编辑字段保存、comment/logs/ccRecords 返回', async ({
  request,
}) => {
  const admin = { 'x-user-id': 'admin' };
  const stamp = `${Date.now()}`;
  const formRes = await request.post('/platform-api/api/forms', {
    headers: admin,
    data: {
      name: `权限表单-${stamp}`,
      dslJson: {
        schemaVersion: 'v1-draft',
        id: `perm-form-${stamp}`,
        name: '权限表单',
        fields: [
          { type: 'text', name: 'f1', label: 'F1' },
          { type: 'text', name: 'f2', label: 'F2' },
          { type: 'text', name: 'f3', label: 'F3' },
        ],
      },
    },
  });
  expect(formRes.status()).toBe(201);
  const form = (await formRes.json()) as { id: number };
  const flowDsl = {
    id: `perm-flow-${stamp}`,
    name: `权限流程-${stamp}`,
    version: 1,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 't1',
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
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 'end' },
    ],
  };
  const flowRes = await request.post('/platform-api/api/flows', {
    headers: admin,
    data: { name: `权限流程-${stamp}`, formRef: form.id, dslJson: flowDsl },
  });
  expect(flowRes.status()).toBe(201);
  const flow = (await flowRes.json()) as { id: number };
  const pubRes = await request.post('/platform-api/api/publish', {
    headers: admin,
    data: { formId: form.id, flowId: flow.id },
  });
  expect(pubRes.status()).toBe(201);

  const startRes = await request.post('/platform-api/api/instances', {
    headers: { 'x-user-id': 'u-4001' },
    data: {
      flowDefId: flow.id,
      formData: { f1: '甲', f2: '乙', f3: '丙' },
      clientMutationId: randomUUID(),
    },
  });
  expect(startRes.status()).toBe(201);
  const inst = (await startRes.json()) as { id: number };

  const todo = (await (await request.get('/platform-api/api/my-todo?assignee=u-1001')).json()) as {
    id: number;
    instanceId: number;
  }[];
  const task = todo.find((item) => item.instanceId === inst.id);
  expect(task).toBeTruthy();

  // 详情返回当前节点字段权限、顶层 logs 与 ccRecords
  const before = (await (await request.get(`/platform-api/api/instances/${inst.id}`)).json()) as {
    instance: { formSnapshot: Record<string, unknown> };
    fieldPermissions?: { field: string }[];
    logs?: unknown[];
    ccRecords?: unknown[];
  };
  expect(before.instance.formSnapshot).toEqual({ f1: '甲', f3: '丙' });
  expect(before.fieldPermissions?.map((item) => item.field)).toEqual(['f1', 'f2', 'f3']);
  expect(Array.isArray(before.logs)).toBe(true);
  expect(Array.isArray(before.ccRecords)).toBe(true);

  const approver = { 'x-user-id': 'u-1001' };
  // 改只读 / 隐藏字段都被 403 拒绝
  for (const forbidden of [{ f1: '改甲' }, { f2: '改乙' }]) {
    const res = await request.post(`/platform-api/api/tasks/${task!.id}/act`, {
      headers: approver,
      data: {
        action: 'APPROVED',
        formData: { f1: '甲', f2: '乙', f3: '丙', ...forbidden },
        comment: '越权尝试',
        clientMutationId: randomUUID(),
      },
    });
    expect(res.status()).toBe(403);
    expect(((await res.json()) as { error?: { code?: string } }).error?.code).toBe('FORBIDDEN');
  }

  // 未改动字段原样回传 + 修改可编辑字段 f3 + 审批意见
  const okRes = await request.post(`/platform-api/api/tasks/${task!.id}/act`, {
    headers: approver,
    data: {
      action: 'APPROVED',
      formData: { f1: '甲', f2: '乙', f3: '丁' },
      comment: '已核对，同意',
      clientMutationId: randomUUID(),
    },
  });
  expect(okRes.status()).toBe(201);

  const after = (await (await request.get(`/platform-api/api/instances/${inst.id}`)).json()) as {
    instance: { status: string; formSnapshot: Record<string, unknown> };
    tasks: { id: number; comment?: string }[];
    logs: { action?: string; detail?: { comment?: string } }[];
  };
  expect(after.instance.status).toBe('COMPLETED');
  expect(after.instance.formSnapshot).toMatchObject({ f1: '甲', f2: '乙', f3: '丁' });
  expect(after.tasks.find((item) => item.id === task!.id)?.comment).toBe('已核对，同意');
  expect(after.logs.some((log) => log.detail?.comment === '已核对，同意')).toBe(true);

  const done = (await (await request.get('/platform-api/api/my-done?assignee=u-1001')).json()) as {
    instanceId: string;
    comment?: string;
  }[];
  const doneRow = done.find((item) => String(item.instanceId) === String(inst.id));
  expect(doneRow?.comment).toBe('已核对，同意');
});

test('撤销申请、代理待办与 my-todo 新字段（4f5fa68）', async ({ request }) => {
  const applicant = { 'x-user-id': 'u-4001' };
  const approver = { 'x-user-id': 'u-1001' };
  const startInstance = async (reason: string) => {
    const res = await request.post('/platform-api/api/instances', {
      headers: applicant,
      data: { flowDefId: 1, formData: { days: 2, reason }, clientMutationId: randomUUID() },
    });
    expect(res.status()).toBe(201);
    return (await res.json()) as { id: number };
  };
  const findTodo = async (user: string, instanceId: number) => {
    const list = (await (
      await request.get(`/platform-api/api/my-todo?assignee=${user}`)
    ).json()) as {
      id: number;
      taskId?: string;
      instanceId: number;
      assignee: string;
      title?: string;
      nodeName?: string;
      applicant?: string;
      formData?: Record<string, unknown>;
      delegated?: boolean;
      status: string;
    }[];
    return list.find((item) => item.instanceId === instanceId && item.status === 'PENDING');
  };

  // my-todo 新字段
  const inst1 = await startInstance('my-todo 新字段');
  const todo = await findTodo('u-1001', inst1.id);
  expect(todo).toBeTruthy();
  expect(todo!.taskId).toBe(String(todo!.id));
  expect(todo!.title).toBeTruthy();
  expect(todo!.nodeName).toBe('主管审批');
  expect(todo!.applicant).toBe('u-4001');
  expect(todo!.formData?.reason).toBe('my-todo 新字段');
  expect(todo!.delegated).toBe(false);

  // 代理授权：代理人的 my-todo 出现 delegated 任务，审批后归属实际操作人
  const now = Date.now();
  const dgRes = await request.post('/platform-api/api/delegations', {
    headers: approver,
    data: {
      principalId: 'u-1001',
      agentId: 'u-1002',
      scope: 'ALL',
      startAt: new Date(now - 3600_000).toISOString(),
      endAt: new Date(now + 7200_000).toISOString(),
    },
  });
  expect(dgRes.status()).toBe(201);
  const delegation = (await dgRes.json()) as { id: number };
  const delegatedTask = await findTodo('u-1002', inst1.id);
  expect(delegatedTask).toBeTruthy();
  expect(delegatedTask!.delegated).toBe(true);
  expect(delegatedTask!.assignee).toBe('u-1001');
  const actRes = await request.post(`/platform-api/api/tasks/${delegatedTask!.taskId}/act`, {
    headers: { 'x-user-id': 'u-1002' },
    data: { action: 'APPROVED', comment: '代理通过', clientMutationId: randomUUID() },
  });
  expect(actRes.status()).toBe(201);
  const detail1 = (await (await request.get(`/platform-api/api/instances/${inst1.id}`)).json()) as {
    instance: { status: string };
    logs: { action?: string; actorId?: string }[];
  };
  expect(detail1.instance.status).toBe('COMPLETED');
  expect(
    detail1.logs.some((log) => log.action === 'DELEGATED_APPROVAL' && log.actorId === 'u-1002'),
  ).toBe(true);
  const done2 = (await (await request.get('/platform-api/api/my-done?assignee=u-1002')).json()) as {
    instanceId: string;
    comment?: string;
  }[];
  const done1 = (await (await request.get('/platform-api/api/my-done?assignee=u-1001')).json()) as {
    instanceId: string;
  }[];
  expect(done2.find((row) => String(row.instanceId) === String(inst1.id))?.comment).toBe(
    '代理通过',
  );
  expect(done1.find((row) => String(row.instanceId) === String(inst1.id))).toBeUndefined();
  const revoke = await request.post(`/platform-api/api/delegations/${delegation.id}/revoke`, {
    headers: approver,
    data: {},
  });
  expect(revoke.status()).toBe(201);

  // 撤销：仅发起人；WITHDRAWN；旧任务 409 TASK_ALREADY_COMPLETED
  const inst2 = await startInstance('页面撤销联调');
  const task2 = await findTodo('u-1001', inst2.id);
  expect(task2).toBeTruthy();
  const forbidden = await request.post(`/platform-api/api/instances/${inst2.id}/withdraw`, {
    headers: approver,
    data: {},
  });
  expect(forbidden.status()).toBe(403);
  const withdrawn = await request.post(`/platform-api/api/instances/${inst2.id}/withdraw`, {
    headers: applicant,
    data: {},
  });
  expect(withdrawn.status()).toBe(201);
  expect(((await withdrawn.json()) as { status: string }).status).toBe('WITHDRAWN');
  const oldAct = await request.post(`/platform-api/api/tasks/${task2!.taskId}/act`, {
    headers: approver,
    data: { action: 'APPROVED', clientMutationId: randomUUID() },
  });
  expect(oldAct.status()).toBe(409);
  expect(((await oldAct.json()) as { error?: { code?: string } }).error?.code).toBe(
    'TASK_ALREADY_COMPLETED',
  );
  const withdrawnDetail = (await (
    await request.get(`/platform-api/api/instances/${inst2.id}`)
  ).json()) as { instance: { status: string; currentNode: string | null } };
  expect(withdrawnDetail.instance.status).toBe('WITHDRAWN');
  expect(withdrawnDetail.instance.currentNode).toBeNull();
});

test('运行页（MySQL）：发起人撤销申请', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '申请与审批', exact: true }).click();
  const identity = page
    .locator('.ant-card')
    .filter({ hasText: '当前身份' })
    .locator('.ant-select')
    .first();
  const pickUser = async (username: string) => {
    await identity.click();
    const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
    await expect(dropdown).toBeVisible();
    await dropdown.locator('.ant-select-item-option').filter({ hasText: username }).first().click();
    await expect(dropdown).toBeHidden();
  };
  await pickUser('u-4001');
  await page.getByRole('tab', { name: '发起申请' }).click();
  const applyCard = page.locator('.ant-card').filter({ hasText: '填表发起' }).last();
  await applyCard.locator('.ant-select').first().click();
  const flowDropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await expect(flowDropdown).toBeVisible();
  await page.keyboard.type('请假审批');
  await flowDropdown
    .locator('.ant-select-item-option')
    .filter({ hasText: '请假审批（示例）' })
    .first()
    .click();
  await expect(flowDropdown).toBeHidden();
  await applyCard
    .locator('.ant-form-item')
    .filter({ hasText: '请假天数' })
    .locator('input')
    .fill('1');
  await applyCard
    .locator('.ant-form-item')
    .filter({ hasText: '请假原因' })
    .locator('textarea')
    .fill('页面撤销联调');
  const started = page.waitForResponse(
    (response) =>
      response.url().endsWith('/platform-api/api/instances') &&
      response.request().method() === 'POST',
  );
  await applyCard.getByRole('button', { name: '发起申请' }).click();
  const startedResponse = await started;
  expect(startedResponse.status()).toBe(201);
  const instance = (await startedResponse.json()) as { id: number };

  const drawer = page.locator('.ant-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(`实例 #${instance.id}`).first()).toBeVisible();
  await expect(drawer.getByRole('button', { name: '撤销申请' })).toBeVisible();
  const withdrawn = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/platform-api/api/instances/${instance.id}/withdraw`) &&
      response.request().method() === 'POST',
  );
  await drawer.getByRole('button', { name: '撤销申请' }).click();
  expect((await withdrawn).status()).toBe(201);
  await expect(drawer.getByText('已撤销').first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(400);

  await pickUser('u-1001');
  await page.getByRole('tab', { name: /^待办[（(]/ }).click();
  await expect(
    page.locator('.ant-list-item').filter({ hasText: `实例 #${instance.id}` }),
  ).toHaveCount(0);
});

test('待办事项（R07）：真实 MySQL 待办 → 详情只读 → 页面同意 → 状态回写', async ({
  page,
  request,
}) => {
  // 先通过 API 造一笔真实待办：u-4001 发起 → u-1001 的待办
  const reason = `R07 待办验收 ${Date.now()}`;
  const started = await request.post('/platform-api/api/instances', {
    headers: { 'x-user-id': 'u-4001' },
    data: { flowDefId: 1, formData: { days: 2, reason }, clientMutationId: randomUUID() },
  });
  expect(started.status()).toBe(201);
  const instance = (await started.json()) as { id: number };

  // 打开主站「待办事项」：必须真的请求 /platform-api/api/my-todo
  await page.goto('/');
  const todoResp = page.waitForResponse(
    (response) =>
      response.url().includes('/platform-api/api/my-todo?assignee=') &&
      response.request().method() === 'GET',
  );
  await page.getByRole('tab', { name: '待办事项', exact: true }).click();
  const todoResponse = await todoResp;
  expect(todoResponse.status()).toBe(200);
  expect(new URL(todoResponse.url()).searchParams.get('assignee')).toBe('u-1001');

  const listCard = page.locator('.ant-card').filter({ hasText: '我的待办' }).first();
  await expect(listCard).toBeVisible();
  const row = page
    .locator('.ant-list-item')
    .filter({ hasText: `实例 #${instance.id}` })
    .first();
  await expect(row).toBeVisible();
  await expect(row).toContainText('主管审批');
  await expect(row).toContainText('u-4001');
  // 不再出现旧静态演示数据
  await expect(page.getByText('INS-2026-001')).toHaveCount(0);
  await expect(page.getByText(/示波器/)).toHaveCount(0);

  // 点开 → 详情来自 MySQL：只读表单回显 + 流转时间轴 + 审批按钮
  const detailResp = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/platform-api/api/instances/${instance.id}`) &&
      response.request().method() === 'GET',
  );
  await row.click();
  expect((await detailResp).status()).toBe(200);
  await expect(page.getByText('申请内容（只读）')).toBeVisible();
  await expect(page.getByText('审批流转')).toBeVisible();
  await expect(
    page.locator('.ant-form-item').filter({ hasText: '请假原因' }).locator('textarea'),
  ).toHaveValue(reason);
  const contentCard = page.locator('.ant-card').filter({ hasText: '申请内容（只读）' });
  await expect(contentCard.getByRole('button', { name: /提\s*交/ })).toHaveCount(0);

  // 页面同意：走真实 act 接口 + 审批意见
  const actionCard = page.locator('.ant-card').filter({ hasText: '审批操作' }).last();
  await actionCard.locator('textarea').fill('R07 页面同意');
  await expect(actionCard.getByRole('button', { name: /同\s*意/ })).toBeVisible();
  await expect(actionCard.getByRole('button', { name: /驳\s*回/ })).toBeVisible();
  const acted = page.waitForResponse(
    (response) =>
      response.url().includes('/platform-api/api/tasks/') &&
      response.url().endsWith('/act') &&
      response.request().method() === 'POST',
  );
  await actionCard.getByRole('button', { name: /同\s*意/ }).click();
  expect((await acted).status()).toBe(201);

  // 服务端状态回写：实例完成、意见落库、待办从列表消失
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/platform-api/api/instances/${instance.id}`);
        return ((await res.json()) as { instance: { status: string } }).instance.status;
      },
      { timeout: 10000 },
    )
    .toBe('COMPLETED');
  const detail = (await (
    await page.request.get(`/platform-api/api/instances/${instance.id}`)
  ).json()) as {
    tasks: { comment?: string; status: string }[];
    logs: { action?: string; detail?: { comment?: string } }[];
  };
  expect(detail.tasks[0]?.status).toBe('APPROVED');
  expect(detail.tasks[0]?.comment).toBe('R07 页面同意');
  expect(
    detail.logs.some(
      (log) => log.action === 'TASK_APPROVAL' && log.detail?.comment === 'R07 页面同意',
    ),
  ).toBe(true);
  await expect(
    page.locator('.ant-list-item').filter({ hasText: `实例 #${instance.id}` }),
  ).toHaveCount(0);

  // 切换身份：u-4001（申请人）没有待办 → 空状态，证明列表随身份来自 MySQL
  const identitySelect = page
    .locator('.ant-card')
    .filter({ hasText: '我的待办' })
    .first()
    .locator('.ant-select')
    .first();
  await identitySelect.click();
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await expect(dropdown).toBeVisible();
  const switched = page.waitForResponse(
    (response) =>
      response.url().includes('/platform-api/api/my-todo?assignee=u-4001') &&
      response.request().method() === 'GET',
  );
  await dropdown.locator('.ant-select-item-option').filter({ hasText: 'u-4001' }).first().click();
  await expect(dropdown).toBeHidden();
  expect((await switched).status()).toBe(200);
  await expect(page.getByText('当前身份暂无待办')).toBeVisible();
});

test('R17：新手引导 / 帮助按钮 / 三模板 / 自定义模板入口', async ({ page }) => {
  await page.goto('/');

  // 首次进入：新手引导入口横幅（不遮挡操作）
  await expect(page.getByText(/第一次使用？可以看 5 步新手引导/)).toBeVisible();
  await page.getByRole('button', { name: '打开引导' }).click();
  const guide = page.locator('.ant-modal').filter({ hasText: '新手引导' });
  await expect(guide).toBeVisible();
  // 帮助手册版本 + 本次更新说明（FT-17）
  await expect(guide).toContainText('手册版本：V1.2');
  await expect(guide).toContainText('本次更新说明');
  await expect(guide).toContainText('1. 选模板（可选）');
  await expect(guide).toContainText('5. 系统管理（管理员）');
  await page.locator('.ant-modal-close').click();
  await expect(guide).toBeHidden();

  // 顶栏「帮助」按钮随时可再次打开五步引导
  await page.getByRole('button', { name: /^帮\s*助$/ }).click();
  await expect(guide).toBeVisible();
  await page.locator('.ant-modal-close').click();
  await expect(guide).toBeHidden();

  // 模板与帮助页签：三个内置模板
  await page.getByRole('tab', { name: '模板与帮助', exact: true }).click();
  const cards = page.locator('.template-card');
  await expect(cards.filter({ hasText: '请假申请' })).toBeVisible();
  await expect(cards.filter({ hasText: '费用报销' })).toBeVisible();
  await expect(cards.filter({ hasText: '设备借用' })).toBeVisible();
  expect(await cards.count()).toBeGreaterThanOrEqual(3);

  // 「使用」请假模板 → 切回表单设计器并载入模板字段
  await cards
    .filter({ hasText: '请假申请' })
    .first()
    .getByRole('button', { name: /^使\s*用$/ })
    .click();
  await expect(page.getByRole('tab', { name: '表单设计器', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const workspaceMain = page.locator('main').first();
  await expect(workspaceMain).toContainText('请假类型');
  await expect(workspaceMain).toContainText('请假天数');
  await expect(workspaceMain).toContainText('工作交接人');

  // 把当前画布存为自定义模板 → 出现「自定义」卡片 → 删除
  await page.getByRole('tab', { name: '模板与帮助', exact: true }).click();
  await page.getByRole('button', { name: '把当前画布存为模板' }).click();
  const saveModal = page.locator('.ant-modal').filter({ hasText: '把当前画布存为模板' }).last();
  await saveModal.locator('input').first().fill('E2E 自定义模板');
  await saveModal.getByRole('button', { name: /保\s*存/ }).click();
  const custom = page.locator('.template-card').filter({ hasText: 'E2E 自定义模板' }).first();
  await expect(custom).toBeVisible();
  await expect(custom).toContainText('自定义');
  await custom.getByRole('button', { name: /删\s*除/ }).click();
  await expect(custom).toHaveCount(0);
});

test('R18：系统管理（用户新增/删除、部门维护、代理授权）', async ({ page }) => {
  const uname = `u-96${Date.now().toString().slice(-5)}`;
  await page.goto('/');
  await page.getByRole('tab', { name: '系统管理', exact: true }).click();
  await expect(page.getByRole('button', { name: '新增用户' })).toBeVisible();
  await expect(page.getByText('用户管理（')).toBeVisible();
  // 默认管理员身份 admin 能加载用户列表（含 admin 行）
  await expect(page.locator('tr').filter({ hasText: 'admin' }).first()).toBeVisible();

  // 新增用户 → 出现在列表 → 删除（无引用 → 物理删除）
  await page.getByRole('button', { name: '新增用户' }).click();
  const userModal = page.locator('.ant-modal').filter({ hasText: '新增用户' }).last();
  await userModal.locator('input').first().fill(uname);
  await userModal.getByRole('button', { name: /保\s*存/ }).click();
  const userRow = page.locator('tr').filter({ hasText: uname }).first();
  await expect(userRow).toBeVisible();
  await userRow.getByRole('button', { name: /删\s*除/ }).click();
  await expect(page.locator('tr').filter({ hasText: uname })).toHaveCount(0);

  // FT-19：已被业务数据引用的用户（u-1001 有历史任务）点删除 → 拒绝删除并保留原记录
  const referencedRow = page.locator('tr').filter({ hasText: 'u-1001' }).first();
  await referencedRow.getByRole('button', { name: /删\s*除/ }).click();
  await expect(
    page
      .locator('.ant-message')
      .getByText(/不能删除/)
      .first(),
  ).toBeVisible();
  await expect(page.locator('tr').filter({ hasText: 'u-1001' })).toHaveCount(1);

  // 部门：新增 → 删除
  await page.getByRole('tab', { name: /部门管理/ }).click();
  await page.getByRole('button', { name: '新增部门' }).click();
  const deptModal = page.locator('.ant-modal').filter({ hasText: '新增部门' }).last();
  await deptModal.locator('input').first().fill('E2E 临时部门');
  await deptModal.getByRole('button', { name: /保\s*存/ }).click();
  const deptRow = page.locator('tr').filter({ hasText: 'E2E 临时部门' }).first();
  await expect(deptRow).toBeVisible();
  await deptRow.getByRole('button', { name: /删\s*除/ }).click();
  await expect(page.locator('tr').filter({ hasText: 'E2E 临时部门' })).toHaveCount(0);

  // 代理授权：新增（默认 u-1001 → u-6001，全部审批）→ 撤销
  await page.getByRole('tab', { name: /代理授权/ }).click();
  await page.getByRole('button', { name: '新增代理授权' }).click();
  await expect(page.locator('.ant-message').getByText('代理授权已创建').first()).toBeVisible();
  const activeRow = page.locator('tr').filter({ hasText: '生效中' }).first();
  await expect(activeRow).toBeVisible();
  await activeRow.getByRole('button', { name: /撤\s*销/ }).click();
  await expect(page.locator('.ant-message').getByText('代理授权已撤销').first()).toBeVisible();
});
