import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * 运行页验收（E）：
 * - 必填校验失败不创建实例
 * - 待办：字段权限只读、同意、弃权
 * - 转交：任务改派
 * - 驳回三种目标（initiator / previous / node）各跑一笔
 * - 抄送只留痕、不生成待办
 */

const API = 'http://127.0.0.1:3000/api';

interface FlowNode {
  id: string;
  type: string;
  name?: string;
  assignee?: { source: 'user'; value: string };
  assignees?: string[];
  ccTo?: { source: 'user'; value: string }[];
  reject?: { enabled: boolean; target: 'initiator' | 'previous' | 'node'; nodeId?: string };
}

interface FlowDSL {
  id: string;
  version: number;
  name: string;
  nodes: FlowNode[];
  edges: { from: string; to: string; condition?: string; default?: boolean }[];
}

interface InstanceResponse {
  id: string;
  status: string;
  currentNodeId: string | null;
  tasks: { id: string; nodeId: string; assignee: string; status: string; batch: number }[];
  logs: { action: string; nodeId: string }[];
  ccRecords: { recipients: string[] }[];
  fieldPermissions?: { field: string; readonly: boolean }[];
}

/** 三段顺序流：start → t1(zhang) → t2(li) → t3(wang) → end */
function chainFlow(id: string, reject?: FlowNode['reject']): FlowDSL {
  return {
    id,
    version: 1,
    name: `验收流程 ${id}`,
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 't1',
        type: 'userTask',
        name: '一级审批',
        assignee: { source: 'user', value: 'zhang' },
      },
      { id: 't2', type: 'userTask', name: '二级审批', assignee: { source: 'user', value: 'li' } },
      {
        id: 't3',
        type: 'userTask',
        name: '三级审批',
        assignee: { source: 'user', value: 'wang' },
        ...(reject ? { reject } : {}),
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 't2' },
      { from: 't2', to: 't3' },
      { from: 't3', to: 'end' },
    ],
  };
}

async function createInstance(
  request: APIRequestContext,
  flow: FlowDSL,
  formData: Record<string, unknown> = { days: 3 },
): Promise<InstanceResponse> {
  const response = await request.post(`${API}/instances`, {
    data: { title: `验收-${flow.id}`, applicant: 'yuhe', formData, flow },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as InstanceResponse;
}

async function act(
  request: APIRequestContext,
  taskId: string,
  actor: string,
  action: 'approve' | 'reject' | 'abstain',
  comment?: string,
): Promise<InstanceResponse> {
  const response = await request.post(`${API}/tasks/${taskId}/act`, {
    data: { actor, action, comment },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as InstanceResponse;
}

async function detail(request: APIRequestContext, id: string): Promise<InstanceResponse> {
  const response = await request.get(`${API}/instance/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as InstanceResponse;
}

function taskOf(instance: InstanceResponse, nodeId: string, status = 'PENDING') {
  const task = instance.tasks.find((item) => item.nodeId === nodeId && item.status === status);
  expect(task, `节点 ${nodeId} 应该有 ${status} 任务`).toBeTruthy();
  return task!;
}

function formField(page: Page, label: string) {
  return page.locator('.ant-form-item').filter({ has: page.getByText(label, { exact: true }) });
}

/** antd Select：先点开，再在「可见的」下拉里按文字选，避免列表残留元素干扰 */
async function pickOption(page: Page, select: ReturnType<Page['locator']>, label: string) {
  await select.click();
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await expect(dropdown).toBeVisible();
  await dropdown.getByText(label, { exact: true }).click();
  await expect(dropdown).toBeHidden();
}

async function pickIdentity(page: Page, label: string) {
  await pickOption(
    page,
    page.locator('.ant-card').filter({ hasText: '当前身份' }).locator('.ant-select').first(),
    label,
  );
  await page.waitForTimeout(400);
}

test('必填校验失败不会创建实例和待办', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '运行页' }).click();
  await page.getByText('演示后端', { exact: true }).click();
  await page.getByRole('tab', { name: '发起申请' }).click();

  const before = (await (await request.get(`${API}/instances`)).json()) as unknown[];

  await page.getByRole('button', { name: '发起申请' }).click();
  await expect(page.getByText(/表单校验未通过/)).toBeVisible();

  const after = (await (await request.get(`${API}/instances`)).json()) as unknown[];
  expect(after.length).toBe(before.length);
});

test('待办处理：字段权限只读、同意后进入会签、弃权留痕', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '运行页' }).click();
  await page.getByText('演示后端', { exact: true }).click();
  await page.getByRole('tab', { name: '发起申请' }).click();

  await formField(page, '设备名称').locator('input').fill('示波器');
  const dates = formField(page, '借用时间').locator('input[type="date"]');
  await dates.nth(0).fill('2026-12-01');
  await dates.nth(1).fill('2026-12-10');
  await formField(page, '延期理由').locator('textarea').fill('课题实验需要');
  await formField(page, '单价(元)').locator('input').fill('30000');
  await formField(page, '数量').locator('input').fill('1');
  await page.getByRole('button', { name: '发起申请' }).click();

  const drawer = page.locator('.ant-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(/实例 INS-/)).toBeVisible();
  await expect(drawer.getByText('导师审批').first()).toBeVisible();

  // 当前节点把 reason 设为只读：抽屉里的延期理由应被置灰
  const reason = drawer.locator('.ant-form-item').filter({
    has: page.getByText('延期理由', { exact: true }),
  });
  await expect(reason.locator('textarea')).toBeDisabled();

  // 以张老师身份同意
  await drawer.getByRole('button', { name: /同\s*意/ }).click();
  await expect(drawer.getByText('设备会签').first()).toBeVisible();

  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(600);

  // 切到李主任：待办里弃权
  await pickIdentity(page, '李主任（院系领导）');
  await page.getByRole('tab', { name: /待办/ }).click();
  await page
    .locator('.ant-list-item')
    .filter({ hasText: '设备会签' })
    .first()
    .getByRole('button', { name: /处\s*理/ })
    .click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: /弃\s*权/ }).click();
  await expect(drawer.getByText('已弃权').first()).toBeVisible();
});

test('转交后任务改派，运行页能看到「由谁转交」', async ({ page, request }) => {
  const flow = chainFlow('flow-transfer-e2e');
  const instance = await createInstance(request, flow);
  const task = taskOf(instance, 't1');

  // 接口转交：张老师 → 赵老师
  const transferResponse = await request.post(`${API}/tasks/${task.id}/transfer`, {
    data: { actor: 'zhang', toUser: 'zhao', comment: '我出差，麻烦代办' },
  });
  expect(transferResponse.ok()).toBeTruthy();

  const after = await detail(request, instance.id);
  const moved = after.tasks.find((entry) => entry.id === task.id)!;
  expect(moved.assignee).toBe('zhao');
  expect(after.logs.some((log) => log.action === 'transfer')).toBe(true);

  // 运行页：赵老师待办里能看到这条，抽屉里标出「由 张老师 转交」
  await page.goto('/');
  await page.getByRole('tab', { name: '运行页' }).click();
  await page.getByText('演示后端', { exact: true }).click();
  await pickIdentity(page, '赵老师（设备负责人）');
  await page.getByRole('tab', { name: /待办/ }).click();
  await page.getByRole('button', { name: '刷 新' }).click();

  const item = page.locator('.ant-list-item').filter({ hasText: instance.id });
  await expect(item).toHaveCount(1);
  await item.getByRole('button', { name: /处\s*理/ }).click();

  const drawer = page.locator('.ant-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('由 张老师 转交')).toBeVisible();
});

test('三种驳回目标各跑一笔：initiator / previous / node', async ({ request }) => {
  // initiator：三级审批驳回 → 回到发起人（start 之后的一级审批），新批次
  let initiator = await createInstance(
    request,
    chainFlow('flow-reject-initiator', { enabled: true, target: 'initiator' }),
  );
  initiator = await act(request, taskOf(initiator, 't1').id, 'zhang', 'approve');
  initiator = await act(request, taskOf(initiator, 't2').id, 'li', 'approve');
  initiator = await act(request, taskOf(initiator, 't3').id, 'wang', 'reject', '退回发起人');
  const initiatorDetail = await detail(request, initiator.id);
  expect(initiatorDetail.status).toBe('RUNNING');
  expect(initiatorDetail.logs.some((log) => log.action === 'rewind')).toBe(true);
  // 退回发起人：申请人收到一条待办；申请人重新提交后才再次进入 t1（新批次）
  const applicantTask = initiatorDetail.tasks.filter(
    (task) => task.nodeId === 'start' && task.status === 'PENDING',
  );
  expect(applicantTask).toHaveLength(1);
  expect(applicantTask[0]!.assignee).toBe('yuhe');
  const resubmitted = await act(request, applicantTask[0]!.id, 'yuhe', 'approve');
  const retry = resubmitted.tasks.filter(
    (task) => task.nodeId === 't1' && task.status === 'PENDING',
  );
  expect(retry).toHaveLength(1);
  expect(retry[0]!.batch).toBeGreaterThan(1);
  expect(retry[0]!.assignee).toBe('zhang');

  // previous：驳回直接上游（二级审批 li）
  let previous = await createInstance(
    request,
    chainFlow('flow-reject-previous', { enabled: true, target: 'previous' }),
  );
  previous = await act(request, taskOf(previous, 't1').id, 'zhang', 'approve');
  previous = await act(request, taskOf(previous, 't2').id, 'li', 'approve');
  previous = await act(request, taskOf(previous, 't3').id, 'wang', 'reject');
  const previousDetail = await detail(request, previous.id);
  expect(previousDetail.currentNodeId).toBe('t2');
  expect(
    previousDetail.tasks.filter((task) => task.nodeId === 't2' && task.status === 'PENDING'),
  ).toHaveLength(1);

  // node：驳回到指定上游节点（一级审批）
  let toNode = await createInstance(
    request,
    chainFlow('flow-reject-node', { enabled: true, target: 'node', nodeId: 't1' }),
  );
  toNode = await act(request, taskOf(toNode, 't1').id, 'zhang', 'approve');
  toNode = await act(request, taskOf(toNode, 't2').id, 'li', 'approve');
  toNode = await act(request, taskOf(toNode, 't3').id, 'wang', 'reject');
  const nodeDetail = await detail(request, toNode.id);
  expect(nodeDetail.currentNodeId).toBe('t1');
  expect(
    nodeDetail.tasks.filter((task) => task.nodeId === 't1' && task.status === 'PENDING'),
  ).toHaveLength(1);
});

test('抄送只留痕：有记录、无需确认、不生成待办', async ({ request }) => {
  const flow: FlowDSL = {
    id: 'flow-cc-e2e',
    version: 1,
    name: '抄送验收',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 't1', type: 'userTask', name: '审批', assignee: { source: 'user', value: 'zhang' } },
      { id: 'cc', type: 'cc', name: '抄送设备管理员', ccTo: [{ source: 'user', value: 'wang' }] },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 't1' },
      { from: 't1', to: 'cc' },
      { from: 'cc', to: 'end' },
    ],
  };

  const instance = await createInstance(request, flow);
  await act(request, taskOf(instance, 't1').id, 'zhang', 'approve');

  const after = await detail(request, instance.id);
  expect(after.status).toBe('COMPLETED');
  expect(after.ccRecords).toHaveLength(1);
  expect(after.ccRecords[0]!.recipients).toEqual(['wang']);
  expect(after.tasks.filter((item) => item.status === 'PENDING')).toHaveLength(0);
  expect(after.logs.some((log) => log.action === 'cc')).toBe(true);
});

test('运行页可选已发布应用发起，实例绑定发布版本', async ({ page, request }) => {
  const form = {
    schemaVersion: 'v1-draft',
    id: 'form-published-e2e',
    name: '发布表单',
    fields: [{ type: 'text', name: 'title', label: '标题', required: true }],
  };
  const flow = {
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 'a', type: 'userTask', name: '审批', assignee: { source: 'user', value: 'zhang' } },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'end' },
    ],
  };
  const published = await request.post(`${API}/published-apps`, {
    data: { name: `发布应用-${Date.now()}`, form, flow },
  });
  expect(published.ok()).toBeTruthy();
  const app = (await published.json()) as { id: string; name: string };

  await page.goto('/');
  await page.getByRole('tab', { name: '运行页' }).click();
  await page.getByText('演示后端', { exact: true }).click();
  await page.getByRole('tab', { name: '发起申请' }).click();

  const applyCard = page.locator('.ant-card').filter({ hasText: '填表发起' }).last();
  await pickOption(page, applyCard.locator('.ant-select').first(), `${app.name}（已发布）`);
  await applyCard
    .locator('.ant-form-item')
    .filter({ hasText: '标题' })
    .locator('input')
    .fill('已发布应用发起');
  await applyCard.getByRole('button', { name: '发起申请' }).click();

  const drawer = page.locator('.ant-drawer');
  await expect(drawer).toBeVisible();
  const instanceId = (await drawer.getByText(/实例 INS-/).textContent())?.match(
    /INS-[a-z0-9]+/,
  )?.[0];
  expect(instanceId).toBeTruthy();
  const detail = await request.get(`${API}/instance/${instanceId}`);
  const body = (await detail.json()) as { flowId: string; title: string };
  expect(body.flowId).toBe(app.id);
  expect(body.title).toBe(app.name);
});
