import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * 设备借用主场景覆盖（E2E-01b）：
 * - 5 万元金额分支（≥ 50000 走贵重审批）
 * - 7 天 / 8 天边界（days > 7 走会签）
 * - 抄送留痕
 * - 双人会签（all 模式）
 * - 版本隔离：旧实例固定用创建时的流程快照
 */

const API = 'http://127.0.0.1:3000/api';

interface Task {
  id: string;
  nodeId: string;
  assignee: string;
  status: string;
  batch: number;
}

interface Instance {
  id: string;
  status: string;
  currentNodeId: string | null;
  tasks: Task[];
  logs: { action: string; nodeId: string }[];
  ccRecords: { recipients: string[]; nodeName: string }[];
}

interface Flow {
  id: string;
  version: number;
  name: string;
  nodes: Record<string, unknown>[];
  edges: Record<string, unknown>[];
}

async function createInstance(
  request: APIRequestContext,
  flow: Flow,
  formData: Record<string, unknown>,
): Promise<Instance> {
  const response = await request.post(`${API}/instances`, {
    data: { title: `设备借用-${flow.id}`, applicant: 'applicant', formData, flow },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Instance;
}

async function act(
  request: APIRequestContext,
  taskId: string,
  actor: string,
  action: 'approve' | 'reject' | 'abstain',
): Promise<Instance> {
  const response = await request.post(`${API}/tasks/${taskId}/act`, {
    data: { actor, action },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Instance;
}

async function detail(request: APIRequestContext, id: string): Promise<Instance> {
  const response = await request.get(`${API}/instance/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Instance;
}

function pending(instance: Instance, nodeId: string): Task {
  const task = instance.tasks.find((item) => item.nodeId === nodeId && item.status === 'PENDING');
  expect(task, `节点 ${nodeId} 应有待办`).toBeTruthy();
  return task!;
}

/** 设备借用流程：start → 导师(zhang) → [days>7] 双人会签(li,wang) → 抄送(wang) → end */
function deviceFlow(id: string, version = 1): Flow {
  return {
    id,
    version,
    name: '设备借用（天数分支 + 双人会签 + 抄送）',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'tutor',
        type: 'userTask',
        name: '导师审批',
        assignee: { source: 'user', value: 'zhang' },
      },
      { id: 'gateway', type: 'exclusiveGateway', name: '天数分支', gatewayType: 'exclusive' },
      {
        id: 'countersign',
        type: 'countersign',
        name: '设备会签',
        assignees: ['li', 'wang'],
        countersign: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
      },
      { id: 'cc', type: 'cc', name: '抄送设备管理员', ccTo: [{ source: 'user', value: 'wang' }] },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'tutor' },
      { from: 'tutor', to: 'gateway' },
      { from: 'gateway', to: 'countersign', condition: 'days > 7' },
      { from: 'gateway', to: 'cc', default: true },
      { from: 'countersign', to: 'cc' },
      { from: 'cc', to: 'end' },
    ],
  };
}

/** 金额分支：start → gateway(value>=50000) → 贵重审批(li) / 普通审批(wang) → end */
function amountFlow(id: string): Flow {
  return {
    id,
    version: 1,
    name: '设备借用（金额分支）',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 'gateway', type: 'exclusiveGateway', name: '金额分支', gatewayType: 'exclusive' },
      {
        id: 'expensive',
        type: 'userTask',
        name: '贵重审批',
        assignee: { source: 'user', value: 'li' },
      },
      {
        id: 'normal',
        type: 'userTask',
        name: '普通审批',
        assignee: { source: 'user', value: 'wang' },
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'gateway' },
      { from: 'gateway', to: 'expensive', condition: 'value >= 50000' },
      { from: 'gateway', to: 'normal', default: true },
      { from: 'expensive', to: 'end' },
      { from: 'normal', to: 'end' },
    ],
  };
}

test('7 天：不触发会签，导师同意后直接结束', async ({ request }) => {
  const flow = deviceFlow('flow-days-7');
  const instance = await createInstance(request, flow, { days: 7, value: 30000 });
  const approved = await act(request, pending(instance, 'tutor').id, 'zhang', 'approve');

  expect(approved.status).toBe('COMPLETED');
  expect(approved.tasks.filter((task) => task.nodeId === 'countersign')).toHaveLength(0);
});

test('8 天：进入双人会签，两人都同意后结束', async ({ request }) => {
  const flow = deviceFlow('flow-days-8');
  const instance = await createInstance(request, flow, { days: 8, value: 30000 });
  let current = await act(request, pending(instance, 'tutor').id, 'zhang', 'approve');

  const countersignTasks = current.tasks.filter(
    (task) => task.nodeId === 'countersign' && task.status === 'PENDING',
  );
  expect(countersignTasks).toHaveLength(2);
  expect(countersignTasks.map((task) => task.assignee).sort()).toEqual(['li', 'wang']);

  // 只同意一人时流程仍停着
  current = await act(request, countersignTasks[0]!.id, countersignTasks[0]!.assignee, 'approve');
  expect(current.status).toBe('RUNNING');

  current = await act(request, countersignTasks[1]!.id, countersignTasks[1]!.assignee, 'approve');
  expect(current.status).toBe('COMPLETED');
});

test('抄送：双人会签通过后留痕，不生成待办', async ({ request }) => {
  const flow = deviceFlow('flow-cc-8');
  const instance = await createInstance(request, flow, { days: 8, value: 30000 });
  let current = await act(request, pending(instance, 'tutor').id, 'zhang', 'approve');
  for (const task of current.tasks.filter(
    (item) => item.nodeId === 'countersign' && item.status === 'PENDING',
  )) {
    current = await act(request, task.id, task.assignee, 'approve');
  }

  const after = await detail(request, instance.id);
  expect(after.status).toBe('COMPLETED');
  expect(after.ccRecords).toHaveLength(1);
  expect(after.ccRecords[0]!.recipients).toEqual(['wang']);
  expect(after.tasks.filter((task) => task.status === 'PENDING')).toHaveLength(0);
});

test('5 万元分支：49999 走普通审批，50000 走贵重审批', async ({ request }) => {
  const flow = amountFlow('flow-amount');

  const normal = await createInstance(request, flow, { value: 49999, days: 3 });
  expect(normal.currentNodeId).toBe('normal');
  expect(pending(normal, 'normal').assignee).toBe('wang');

  const expensive = await createInstance(request, flow, { value: 50000, days: 3 });
  expect(expensive.currentNodeId).toBe('expensive');
  expect(pending(expensive, 'expensive').assignee).toBe('li');
});

test('版本隔离：旧实例仍走创建时的流程快照', async ({ request }) => {
  // v1 导师是 zhang；v2 改成 li
  const v1 = deviceFlow('flow-versioned', 1);
  const v2 = deviceFlow('flow-versioned', 2);
  v2.nodes = v2.nodes.map((node) =>
    node.id === 'tutor' ? { ...node, assignee: { source: 'user', value: 'li' } } : node,
  );

  const oldInstance = await createInstance(request, v1, { days: 3, value: 1000 });
  const newInstance = await createInstance(request, v2, { days: 3, value: 1000 });

  expect(pending(oldInstance, 'tutor').assignee).toBe('zhang');
  expect(pending(newInstance, 'tutor').assignee).toBe('li');

  // 旧实例继续按 v1 流转：zhang 同意后结束
  const done = await act(request, pending(oldInstance, 'tutor').id, 'zhang', 'approve');
  expect(done.status).toBe('COMPLETED');
});
