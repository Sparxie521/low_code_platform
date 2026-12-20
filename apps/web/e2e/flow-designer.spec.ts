import { expect, test, type Page } from '@playwright/test';

/**
 * 流程设计器端到端（E2E-01a）+ 画布帧率（G04：≥ 50 FPS）。
 *
 * 流程设计器是独立应用，跑在 5174；Playwright 的 webServer 里已经把它一起拉起来。
 */

const FLOW = process.env.FLOW_DESIGNER_URL ?? 'http://127.0.0.1:5174/';

interface Node {
  id: string;
  type: string;
  name?: string;
  assignee?: { source: 'user'; value: string };
}

interface Edge {
  from: string;
  to: string;
  condition?: string;
  default?: boolean;
}

function minimalFlow() {
  return {
    id: 'flow-e2e-minimal',
    version: 1,
    name: '端到端最小流程',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'approve',
        type: 'userTask',
        name: '审批',
        assignee: { source: 'user', value: 'zhang' },
      },
      { id: 'end', type: 'end', name: '结束' },
    ] as Node[],
    edges: [
      { from: 'start', to: 'approve' },
      { from: 'approve', to: 'end' },
    ] as Edge[],
  };
}

/** 50 个节点的链式流程，用来压画布 */
function bigFlow(nodeCount = 50) {
  const nodes: Node[] = [{ id: 'start', type: 'start', name: '开始' }];
  for (let i = 1; i <= nodeCount - 2; i += 1) {
    nodes.push({
      id: `n${i}`,
      type: 'userTask',
      name: `审批 ${i}`,
      assignee: { source: 'user', value: 'zhang' },
    });
  }
  nodes.push({ id: 'end', type: 'end', name: '结束' });

  const edges: Edge[] = [];
  for (let i = 0; i < nodes.length - 1; i += 1) {
    edges.push({ from: nodes[i]!.id, to: nodes[i + 1]!.id });
  }
  return { id: 'flow-e2e-big', version: 1, name: `压测流程（${nodeCount} 节点）`, nodes, edges };
}

async function importFlow(page: Page, flow: unknown) {
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'flow.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(flow), 'utf8'),
    });
}

test('FT-08：主站单步调试不写正式实例或待办', async ({ page, request }) => {
  const readCounts = async () => {
    const instances = await request.get('/api/instances');
    const todos = await request.get('/api/my-todo?assignee=zhang');
    expect(instances.ok()).toBe(true);
    expect(todos.ok()).toBe(true);
    return [(await instances.json()).length, (await todos.json()).length];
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
      buffer: Buffer.from(JSON.stringify(minimalFlow())),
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

for (const publishSucceeds of [true, false]) {
  test(`流程发布${publishSucceeds ? '成功' : '失败'}后通知表单历史`, async ({ page }) => {
    await page.addInitScript(() => {
      (window as Window & { publishedCount?: number }).publishedCount = 0;
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'flow-designer:published') {
          (window as Window & { publishedCount?: number }).publishedCount! += 1;
        }
      });
    });
    await page.route('**/platform-api/api/flow-definitions', (route) =>
      route.fulfill({ status: 201, json: { id: 37, revision: 1, version: 1 } }),
    );
    await page.route('**/platform-api/api/forms', (route) =>
      route.fulfill({ status: 201, json: { id: 23 } }),
    );
    await page.route('**/platform-api/api/publish', (route) =>
      route.fulfill(
        publishSucceeds
          ? { status: 201, json: { id: 9 } }
          : { status: 500, json: { error: { code: 'INTERNAL_ERROR', message: '测试发布失败' } } },
      ),
    );
    await page.goto('/');
    await page.getByRole('tab', { name: '流程设计器', exact: true }).click();
    const flow = page.frameLocator('iframe[title="流程设计器"]');
    await flow
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: 'flow.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(minimalFlow())),
      });
    await flow
      .locator('input[type="file"]')
      .nth(1)
      .setInputFiles({
        name: 'form.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            name: '测试表单',
            fields: [{ name: 'reason', label: '原因', type: 'text' }],
          }),
        ),
      });
    await expect(flow.getByRole('button', { name: '测试表单', exact: true })).toBeVisible();
    await flow.getByRole('button', { name: '发布', exact: true }).click();
    await flow.getByRole('button', { name: /确认发布/ }).click();
    await expect(flow.getByText(publishSucceeds ? /已发布/ : /应用发布失败/)).toBeVisible();
    expect(
      await page.evaluate(() => (window as Window & { publishedCount?: number }).publishedCount),
    ).toBe(publishSucceeds ? 1 : 0);
  });
}

test('流程设计器：导入最小流程 → 渲染 → 保存到后端', async ({ page }) => {
  await page.goto(FLOW);
  await expect(page.locator('.react-flow__pane')).toBeVisible();

  await importFlow(page, minimalFlow());
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);

  await page.getByRole('button', { name: '保存到后端' }).click();
  await expect(page.getByText(/保存成功/)).toBeVisible({ timeout: 15_000 });
});

test('FT-07：点击发布错误可定位到对应流程节点', async ({ page }) => {
  await page.goto(FLOW);
  await page.getByRole('button', { name: '发布', exact: true }).click();

  const issue = '定位错误：开始节点 开始(start) 没有出线';
  await expect(page.getByRole('button', { name: issue })).toBeVisible();
  await page.getByRole('button', { name: issue }).click();

  await expect(page.locator('.config-panel')).toBeVisible();
  await expect(page.locator('.config-panel')).toContainText('开始');
  await expect(page.locator('.modal-mask')).toHaveCount(0);
});

test('主站流程初始化不会循环发送 ready', async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { flowReadyCount?: number }).flowReadyCount = 0;
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'flow-designer:ready') {
        (window as Window & { flowReadyCount?: number }).flowReadyCount! += 1;
      }
    });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '流程设计器', exact: true }).click();
  await expect(
    page.frameLocator('iframe[title="流程设计器"]').locator('.react-flow__pane'),
  ).toBeVisible();
  await page.waitForTimeout(1200);
  const count = await page.evaluate(
    () => (window as Window & { flowReadyCount?: number }).flowReadyCount ?? 0,
  );
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThanOrEqual(2); // 开发模式 StrictMode 可能挂载两次
  await page.waitForTimeout(1200);
  expect(
    await page.evaluate(() => (window as Window & { flowReadyCount?: number }).flowReadyCount),
  ).toBe(count);
});

test('流程设计器：从空白流程拖入审批节点并连通主链路', async ({ page }) => {
  await page.goto(FLOW);
  await expect(page.locator('.react-flow__node')).toHaveCount(2);

  const approvalMaterial = page.locator('.node-panel-item').filter({ hasText: '审批' });
  const canvas = page.locator('.react-flow__pane');
  const sourceBox = await approvalMaterial.boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(sourceBox).toBeTruthy();
  expect(canvasBox).toBeTruthy();

  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
  await page.mouse.up();

  const approvalNode = page.locator('.react-flow__node').filter({ hasText: '未配置审批人' });
  await expect(approvalNode).toHaveCount(1);
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  const approvalId = await approvalNode.getAttribute('data-id');
  expect(approvalId).toBeTruthy();

  await page
    .locator('.react-flow__node[data-id="start"] .react-flow__handle.source')
    .dragTo(page.locator(`.react-flow__node[data-id="${approvalId}"] .react-flow__handle.target`));
  await page
    .locator(`.react-flow__node[data-id="${approvalId}"] .react-flow__handle.source`)
    .dragTo(page.locator('.react-flow__node[data-id="end"] .react-flow__handle.target'));

  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
});

test('画布帧率：50 节点拖动时 ≥ 50 FPS', async ({ page }) => {
  await page.goto(FLOW);
  await importFlow(page, bigFlow(50));
  await expect(page.locator('.react-flow__node')).toHaveCount(50);
  await page.waitForTimeout(1500);

  // 启动 rAF 采样
  await page.evaluate(() => {
    const frames: number[] = [];
    let previous = performance.now();
    const tick = (now: number) => {
      frames.push(now - previous);
      previous = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as unknown as { __frames: number[] }).__frames = frames;
  });

  const pane = await page.locator('.react-flow__pane').boundingBox();
  expect(pane).toBeTruthy();
  const cx = pane!.x + pane!.width / 2;
  const cy = pane!.y + pane!.height / 2;

  // 按住画布拖动 1.2 秒（真实交互，不是空转 rAF）
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 0; i < 60; i += 1) {
    await page.mouse.move(cx + i * 6, cy + Math.sin(i / 4) * 60);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();

  const stats = await page.evaluate(() => {
    const frames = (window as unknown as { __frames: number[] }).__frames ?? [];
    const total = frames.reduce((sum, value) => sum + value, 0);
    return { count: frames.length, total };
  });

  const fps = stats.total > 0 ? (stats.count / stats.total) * 1000 : 0;
  console.info(`[fps] 50 节点拖动：${fps.toFixed(1)} FPS（${stats.count} 帧）`);
  expect(fps, '画布帧率低于 50 FPS').toBeGreaterThanOrEqual(50);
});

test('重开服务端草稿、绑定表单发布并按发布 ID 发起审批', async ({ page, request }) => {
  const api = 'http://127.0.0.1:3000/api';
  const flow = { ...minimalFlow(), id: 'e2e-reopen-publish' };
  const saved = await request.post(`${api}/flow-definitions`, { data: flow });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`${FLOW}?api=${encodeURIComponent('http://127.0.0.1:3000')}`);
  page.once('dialog', (dialog) => dialog.accept(flow.id));
  await page.getByRole('button', { name: '打开服务端草稿' }).click();
  await expect(page.getByText(/已打开草稿/)).toBeVisible();
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page
    .locator('input[type=file]')
    .nth(1)
    .setInputFiles({
      name: 'form.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          id: 'e2e-form',
          name: '申请表',
          schemaVersion: 'v1-draft',
          fields: [{ name: 'amount', label: '金额', type: 'number' }],
        }),
      ),
    });
  await page.getByRole('button', { name: '发布', exact: true }).click();
  const response = page.waitForResponse(
    (r) => r.url() === `${api}/published-apps` && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '确认发布' }).click();
  const publication = await response;
  expect(publication.ok()).toBeTruthy();
  const { id } = await publication.json();
  const created = await request.post(`${api}/instances`, {
    data: { flowId: id, formData: { amount: 10 } },
  });
  expect(created.ok()).toBeTruthy();
  expect((await created.json()).tasks[0].assignee).toBe('zhang');
});

test('导入断开的审批链时定位不可达节点并保留原画布', async ({ page }) => {
  await page.goto(FLOW);
  await expect(page.locator('.react-flow__pane')).toBeVisible();
  const originalCount = await page.locator('.react-flow__node').count();
  const flow = minimalFlow();
  flow.nodes.push(
    {
      id: 'detached-a',
      type: 'userTask',
      name: '备用审批',
      assignee: { source: 'user', value: 'zhang' },
    },
    { id: 'detached-b', type: 'end', name: '备用结束' },
  );
  flow.edges.push({ from: 'detached-a', to: 'detached-b' });
  await importFlow(page, flow);
  await expect(page.getByText(/节点 备用结束.*从开始节点不可达/)).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(originalCount);
});
