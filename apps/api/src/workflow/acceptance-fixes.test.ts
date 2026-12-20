import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { validateExpression } from './expression-check';
import type { FlowDSL } from './flow-types';
import { WorkflowService } from './workflow.service';

function chainFlow(extra?: Partial<FlowDSL['nodes'][number]>): FlowDSL {
  return {
    id: 'flow-acceptance',
    version: 1,
    name: '验收流程',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 'a', type: 'userTask', name: '审批A', assignee: { source: 'user', value: 'zhang' } },
      {
        id: 'b',
        type: 'userTask',
        name: '审批B',
        assignee: { source: 'user', value: 'li' },
        ...(extra ?? {}),
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'end' },
    ],
  };
}

let service: WorkflowService;

beforeAll(() => {
  process.env.WORKFLOW_DATA_FILE = join(mkdtempSync(join(tmpdir(), 'wf-acc-')), 'workflow.json');
  service = new WorkflowService();
});

afterAll(() => {
  delete process.env.WORKFLOW_DATA_FILE;
});

describe('FT-09 驳回至发起人：申请人拿到待办', () => {
  it('退到发起人后只有申请人有 1 条待办，申请人重新提交后再次进入 A', () => {
    const flow = chainFlow({
      reject: { enabled: true, target: 'initiator' },
    });
    const instance = service.create({
      title: '驳回测试',
      applicant: 'applicant',
      formData: {},
      flow,
    });
    const taskA = instance.tasks.find(
      (task) => task.assignee === 'zhang' && task.status === 'PENDING',
    )!;
    service.act(taskA.id, 'zhang', 'approve');
    const taskB = instance.tasks.find(
      (task) => task.assignee === 'li' && task.status === 'PENDING',
    )!;
    const afterReject = service.act(taskB.id, 'li', 'reject', '补充说明');

    expect(afterReject.status).toBe('RUNNING');
    expect(afterReject.currentNodeId).toBe('start');
    const pending = afterReject.tasks.filter((task) => task.status === 'PENDING');
    expect(pending).toHaveLength(1);
    expect(pending[0]!.assignee).toBe('applicant');
    // B 的原任务结束，历史保留驳回人、理由与回退目标
    expect(afterReject.tasks.find((task) => task.id === taskB.id)!.status).toBe('REJECTED');
    expect(afterReject.logs.some((log) => log.action === 'reject' && log.actor === 'li')).toBe(
      true,
    );
    expect(afterReject.logs.some((log) => log.action === 'rewind')).toBe(true);

    // 申请人重新提交后回到 A（新批次）
    const afterResubmit = service.act(pending[0]!.id, 'applicant', 'approve');
    expect(afterResubmit.currentNodeId).toBe('a');
    const newTaskA = afterResubmit.tasks.find(
      (task) => task.assignee === 'zhang' && task.status === 'PENDING' && task.batch > 1,
    );
    expect(newTaskA).toBeTruthy();
  });
});

describe('FT-13 批次关闭后剩余任务取消', () => {
  it('全员会签任一同意后，其余待办被取消而不是留在 PENDING', () => {
    const flow: FlowDSL = {
      id: 'flow-single-pass',
      version: 1,
      name: '或签',
      nodes: [
        { id: 'start', type: 'start', name: '开始' },
        {
          id: 'cs',
          type: 'countersign',
          name: '或签',
          assignees: ['zhang', 'li'],
          countersign: { mode: 'any', rejectPolicy: 'oneVoteVeto' },
        },
        { id: 'end', type: 'end', name: '结束' },
      ],
      edges: [
        { from: 'start', to: 'cs' },
        { from: 'cs', to: 'end' },
      ],
    };
    const instance = service.create({
      title: '或签测试',
      applicant: 'applicant',
      formData: {},
      flow,
    });
    const first = instance.tasks.find((task) => task.assignee === 'zhang')!;
    const second = instance.tasks.find((task) => task.assignee === 'li')!;
    service.act(first.id, 'zhang', 'approve');

    const detail = service.detail(instance.id) as unknown as {
      status: string;
      tasks: { id: string; status: string }[];
    };
    expect(detail.status).toBe('COMPLETED');
    expect(detail.tasks.every((task) => task.status !== 'PENDING')).toBe(true);
    expect(detail.tasks.find((task) => task.id === second.id)!.status).toBe('CANCELLED');
  });
});

describe('FT-06 字段权限：隐藏与可编辑、越权拦截', () => {
  it('只读 / 隐藏字段的修改被拒绝（FORBIDDEN），可编辑字段能保存', () => {
    const base = chainFlow();
    const flow = {
      ...base,
      nodes: base.nodes.map((node) =>
        node.id === 'a'
          ? {
              ...node,
              fieldPermissions: [
                { field: 'f1', readonly: true, hidden: false },
                { field: 'f2', readonly: false, hidden: true },
                { field: 'f3', readonly: false, hidden: false },
              ],
            }
          : node,
      ),
    };
    const instance = service.create({
      title: '权限测试',
      applicant: 'applicant',
      formData: { f1: '甲', f2: '乙', f3: '丙' },
      flow,
    });
    const taskA = instance.tasks.find(
      (task) => task.assignee === 'zhang' && task.status === 'PENDING',
    )!;

    expect(() => service.act(taskA.id, 'zhang', 'approve', undefined, { f1: '改甲' })).toThrowError(
      /越权/,
    );
    expect(() => service.act(taskA.id, 'zhang', 'approve', undefined, { f2: '改乙' })).toThrowError(
      /越权/,
    );

    // 越权失败后原数据不变，任务仍属于 A
    const untouched = service.detail(instance.id) as unknown as {
      formData: Record<string, unknown>;
      tasks: { id: string; status: string; assignee: string }[];
      currentNodeId: string;
    };
    expect(untouched.formData).toEqual({ f1: '甲', f2: '乙', f3: '丙' });
    expect(untouched.currentNodeId).toBe('a');
    expect(untouched.tasks.find((task) => task.id === taskA.id)!.status).toBe('PENDING');

    // 可编辑字段 f3 的修改随审批一起保存
    const saved = service.act(taskA.id, 'zhang', 'approve', undefined, {
      f1: '甲',
      f2: '乙',
      f3: '丁',
    }) as unknown as { formData: Record<string, unknown>; currentNodeId: string };
    expect(saved.formData).toEqual({ f1: '甲', f2: '乙', f3: '丁' });
    expect(saved.currentNodeId).toBe('b');
  });
});

describe('FT-08 单步调试数据隔离', () => {
  it('调试审批不进入正式实例、待办、已办和持久化列表', () => {
    const flow = chainFlow();
    const productionCount = service.list().length;
    const debug = service.createDebug({
      title: 'FT-08 调试',
      applicant: 'debug-applicant',
      formData: { X: 11 },
      flow,
    });
    expect(service.list()).toHaveLength(productionCount);
    expect(service.listDebug()).toContain(debug);

    const task = debug.tasks[0]!;
    service.actDebug(task.id, task.assignee, 'approve');
    expect(service.list()).toHaveLength(productionCount);
    expect(service.myTodo(task.assignee).some((item) => item.instanceId === debug.id)).toBe(false);
    expect(service.myDone(task.assignee).some((item) => item.instanceId === debug.id)).toBe(false);
    expect(
      service
        .listDebug()
        .find((item) => item.id === debug.id)
        ?.logs.at(-1)?.action,
    ).toBe('approve');
  });
});

describe('ST-01 / ST-02 幂等键', () => {
  it('同一个请求键重复发起只生成一个实例', () => {
    const first = service.create(
      { title: '幂等发起', applicant: 'applicant', formData: {} },
      'inst-key-1',
    );
    const second = service.create(
      { title: '幂等发起', applicant: 'applicant', formData: {} },
      'inst-key-1',
    );
    expect(second.id).toBe(first.id);
    expect(service.list().filter((item) => item.title === '幂等发起')).toHaveLength(1);
  });

  it('同一个请求键重复发布只生成一个版本', () => {
    const input = {
      name: '幂等发布',
      form: {
        schemaVersion: 'v1-draft',
        id: 'form-1',
        name: '表单',
        fields: [
          { type: 'text', name: 'title', label: '标题' },
          { type: 'computed', name: 'total', label: '合计', computed: 'len(title) + 1' },
        ],
      },
      flow: {
        nodes: [
          { id: 'start', type: 'start', name: '开始' },
          { id: 'a', type: 'userTask', name: '审批', assignee: { source: 'user', value: 'zhang' } },
          { id: 'end', type: 'end', name: '结束' },
        ],
        edges: [
          { from: 'start', to: 'a' },
          { from: 'a', to: 'end' },
        ],
      },
    };
    const first = service.publish(input, 'pub-key-1') as { id: string };
    const second = service.publish(input, 'pub-key-1') as { id: string };
    expect(second.id).toBe(first.id);
    expect(service.listPublications().filter((app) => app.name === '幂等发布')).toHaveLength(1);
  });
});

describe('NFT-01 表达式安全校验', () => {
  it('合法表达式通过', () => {
    expect(validateExpression('dateDiff(period.start, period.end) + 1')).toBeUndefined();
    expect(validateExpression('days > 7')).toBeUndefined();
    expect(validateExpression('price * qty')).toBeUndefined();
    expect(validateExpression('amount >= 5000 && category !== "office"')).toBeUndefined();
  });

  it('脚本调用、系统对象、原型链和残缺表达式被拒绝', () => {
    expect(validateExpression('eval("1+1")')).toBeDefined();
    expect(validateExpression('window.location')).toBeDefined();
    expect(validateExpression('x.constructor')).toBeDefined();
    expect(validateExpression('alert(1)')).toBeDefined();
    expect(validateExpression('days >')).toBeDefined();
    expect(validateExpression('days +')).toBeDefined();
    expect(validateExpression('(1 + 2')).toBeDefined();
    expect(validateExpression('a = 1')).toBeDefined();
    expect(validateExpression('a; b')).toBeDefined();
  });
});
