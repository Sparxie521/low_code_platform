import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * 量化验收（E2E-01c / G04）：接口 P95 < 200 ms。
 *
 * 采样方式：对每个接口连续请求 N 次（先预热 5 次），记录单次耗时，取 P95。
 * 结果同时写进 test-results/perf.json，便于把数字贴进验收报告。
 */

const API = 'http://127.0.0.1:3000/api';
const SAMPLES = 30;
const WARMUP = 5;
const BUDGET_MS = 200;

interface PerfResult {
  name: string;
  samples: number;
  p50: number;
  p95: number;
  max: number;
}

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(ratio * sorted.length) - 1);
  return sorted[Math.max(0, index)]!;
}

async function measure(
  name: string,
  run: () => Promise<void>,
  samples = SAMPLES,
): Promise<PerfResult> {
  for (let i = 0; i < WARMUP; i += 1) await run();

  const timings: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    await run();
    timings.push(performance.now() - start);
  }

  const sorted = [...timings].sort((a, b) => a - b);
  const result: PerfResult = {
    name,
    samples,
    p50: Number(percentile(sorted, 0.5).toFixed(1)),
    p95: Number(percentile(sorted, 0.95).toFixed(1)),
    max: Number(sorted[sorted.length - 1]!.toFixed(1)),
  };
  console.info(`[perf] ${name}: p50=${result.p50}ms p95=${result.p95}ms max=${result.max}ms`);
  return result;
}

async function createInstance(request: APIRequestContext, title: string) {
  const response = await request.post(`${API}/instances`, {
    data: { title, applicant: 'applicant', formData: { days: 10, device: '示波器' } },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as {
    id: string;
    tasks: { id: string; assignee: string }[];
  };
}

test('接口 P95 均在 200 ms 以内', async ({ request }) => {
  const instance = await createInstance(request, '量化验收-基准实例');
  const taskId = instance.tasks[0]!.id;

  const results: PerfResult[] = [];

  results.push(
    await measure('GET /api/my-todo?assignee=zhang', async () => {
      const response = await request.get(`${API}/my-todo?assignee=zhang`);
      expect(response.ok()).toBeTruthy();
    }),
  );

  results.push(
    await measure('GET /api/instance/:id', async () => {
      const response = await request.get(`${API}/instance/${instance.id}`);
      expect(response.ok()).toBeTruthy();
    }),
  );

  // 发起：每次新建一条实例（会建待办，属于真实写路径）
  results.push(
    await measure(
      'POST /api/instances',
      async () => {
        await createInstance(request, '量化验收-发起');
      },
      20,
    ),
  );

  // 审批：每次先造一条待办，只计时 act 本身
  const actResults: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const fresh = await createInstance(request, `量化验收-审批-${i}`);
    const start = performance.now();
    const response = await request.post(`${API}/tasks/${fresh.tasks[0]!.id}/act`, {
      data: { actor: 'zhang', action: 'approve', comment: '量化验收' },
    });
    actResults.push(performance.now() - start);
    expect(response.ok()).toBeTruthy();
  }
  const actSorted = [...actResults].sort((a, b) => a - b);
  results.push({
    name: 'POST /api/tasks/:id/act',
    samples: actResults.length,
    p50: Number(percentile(actSorted, 0.5).toFixed(1)),
    p95: Number(percentile(actSorted, 0.95).toFixed(1)),
    max: Number(actSorted[actSorted.length - 1]!.toFixed(1)),
  });
  console.info(`[perf] POST /api/tasks/:id/act: p95=${results.at(-1)!.p95}ms`);

  // 基准实例后续还会被其它用例用到，这里把它推到会签，避免留下僵尸待办
  await request.post(`${API}/tasks/${taskId}/act`, {
    data: { actor: 'zhang', action: 'approve' },
  });

  await test.info().attach('perf.json', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json',
  });

  for (const result of results) {
    expect(result.p95, `${result.name} 的 P95 超出 ${BUDGET_MS}ms`).toBeLessThan(BUDGET_MS);
  }
});
