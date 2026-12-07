import { expect, test, type Page } from '@playwright/test';

/**
 * 流程设计器端到端（E2E-01a）+ 画布帧率（G04：≥ 50 FPS）。
 *
 * 流程设计器是独立应用，跑在 5174；Playwright 的 webServer 里已经把它一起拉起来。
 */

const FLOW = 'http://127.0.0.1:5174/';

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

test('流程设计器：导入最小流程 → 渲染 → 保存到后端', async ({ page }) => {
  await page.goto(FLOW);
  await expect(page.locator('.react-flow__pane')).toBeVisible();

  await importFlow(page, minimalFlow());
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);

  await page.getByRole('button', { name: '保存到后端' }).click();
  await expect(page.getByText(/保存成功/)).toBeVisible({ timeout: 15_000 });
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
