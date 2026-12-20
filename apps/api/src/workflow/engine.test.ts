import { describe, expect, it } from 'vitest';

import { DEMO_FLOW } from './demo-flow';
import { actTask, createInstance } from './engine';
import type { FlowDSL } from './flow-types';

function start(formData: Record<string, unknown>) {
  return createInstance(DEMO_FLOW, { title: '设备借用', applicant: 'applicant', formData });
}

/** 三人会签流程：start → 会签(threshold) → end */
function percentFlow(threshold: number): FlowDSL {
  return {
    id: 'flow-percent',
    version: 1,
    name: '比例会签',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      {
        id: 'cs',
        type: 'countersign',
        name: '三人会签',
        assignees: ['a', 'b', 'c'],
        countersign: { mode: 'percentage', rejectPolicy: 'oneVoteVeto', threshold },
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'cs' },
      { from: 'cs', to: 'end' },
    ],
  };
}

function pendingTask(instance: ReturnType<typeof createInstance>, assignee: string) {
  return instance.tasks.find((task) => task.assignee === assignee && task.status === 'PENDING')!;
}

describe('流程引擎：顺序流与排他网关', () => {
  it('3 天（不满足 days > 7）：导师同意后直接结束', () => {
    const instance = start({ days: 3 });
    expect(instance.status).toBe('RUNNING');
    expect(instance.tasks).toHaveLength(1);
    expect(instance.tasks[0]?.assignee).toBe('zhang');
    expect(instance.tasks[0]?.nodeName).toBe('导师审批');

    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'approve');

    expect(instance.status).toBe('COMPLETED');
    expect(instance.logs.map((log) => log.action)).toContain('approve');
  });

  it('10 天（满足 days > 7）：导师同意后进入三人会签，每人一条待办', () => {
    const instance = start({ days: 10 });
    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'approve');

    const pending = instance.tasks.filter((task) => task.status === 'PENDING');
    expect(pending).toHaveLength(3);
    expect(pending.map((task) => task.assignee).sort()).toEqual(['li', 'wang', 'zhao']);
    expect(instance.status).toBe('RUNNING');
  });
});

describe('流程引擎：会签', () => {
  it('三人全票通过后流程结束', () => {
    const instance = start({ days: 10 });
    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'approve');

    for (const assignee of ['li', 'wang', 'zhao']) {
      const task = instance.tasks.find(
        (item) => item.assignee === assignee && item.status === 'PENDING',
      );
      actTask(DEMO_FLOW, instance, task!.id, assignee, 'approve');
    }

    expect(instance.status).toBe('COMPLETED');
    expect(instance.logs.some((log) => log.action === 'countersign-done')).toBe(true);
  });

  it('会签里任意一人驳回，整单终止（一票否决）', () => {
    const instance = start({ days: 10 });
    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'approve');

    const liTask = instance.tasks.find((item) => item.assignee === 'li')!;
    actTask(DEMO_FLOW, instance, liTask.id, 'li', 'reject', '设备档期冲突');

    expect(instance.status).toBe('REJECTED');
    // 批次关闭（驳回）后，剩余未处理任务统一取消，不留僵尸待办
    expect(instance.tasks.filter((task) => task.status === 'PENDING')).toHaveLength(0);
    expect(instance.tasks.filter((task) => task.status === 'CANCELLED')).toHaveLength(2);
  });

  it('只通过一部分人时流程仍然停着', () => {
    const instance = start({ days: 10 });
    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'approve');

    const liTask = instance.tasks.find((item) => item.assignee === 'li')!;
    actTask(DEMO_FLOW, instance, liTask.id, 'li', 'approve');

    expect(instance.status).toBe('RUNNING');
    expect(instance.tasks.filter((task) => task.status === 'PENDING')).toHaveLength(2);
  });
});

describe('流程引擎：比例会签（三人两票的边界）', () => {
  it('阈值 66.66：2/3 = 66.666…% 达标，流程结束', () => {
    const flow = percentFlow(66.66);
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });

    actTask(flow, instance, pendingTask(instance, 'a').id, 'a', 'approve');
    // 首票等待：第一票不推进
    expect(instance.status).toBe('RUNNING');
    actTask(flow, instance, pendingTask(instance, 'b').id, 'b', 'approve');

    expect(instance.status).toBe('COMPLETED');
    expect(instance.logs.some((log) => log.action === 'countersign-done')).toBe(true);
  });

  it('阈值 66.67：同样的 2/3 不达标，继续等待第三人', () => {
    const flow = percentFlow(66.67);
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });

    actTask(flow, instance, pendingTask(instance, 'a').id, 'a', 'approve');
    actTask(flow, instance, pendingTask(instance, 'b').id, 'b', 'approve');

    expect(instance.status).toBe('RUNNING');
    expect(instance.tasks.filter((task) => task.status === 'PENDING')).toHaveLength(1);
  });

  it('提前未达标：剩余票全同意也够不到阈值时立即失败', () => {
    const flow = percentFlow(100);
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });

    actTask(flow, instance, pendingTask(instance, 'a').id, 'a', 'approve');
    actTask(flow, instance, pendingTask(instance, 'b').id, 'b', 'abstain');

    expect(instance.status).toBe('REJECTED');
    expect(instance.logs.some((log) => log.action === 'countersign-failed')).toBe(true);
  });

  it('迟到投票只记日志，不改变已关闭批次的状态', () => {
    const flow = percentFlow(100);
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });

    actTask(flow, instance, pendingTask(instance, 'a').id, 'a', 'approve');
    actTask(flow, instance, pendingTask(instance, 'b').id, 'b', 'abstain');
    expect(instance.status).toBe('REJECTED');

    // 该批次的 c 任务已在批次关闭时被取消；旧页面再提交只记迟到日志，不改状态
    const lateTask = instance.tasks.find((task) => task.assignee === 'c');
    expect(lateTask).toBeTruthy();
    expect(() => {
      actTask(flow, instance, lateTask!.id, 'c', 'approve');
    }).not.toThrow();
    expect(instance.status).toBe('REJECTED');
    expect(instance.logs.some((log) => log.action === 'late-vote')).toBe(true);
  });
});

describe('流程引擎：指定节点驳回与重新入批', () => {
  const flow: FlowDSL = {
    id: 'flow-reject',
    version: 1,
    name: '驳回重入',
    nodes: [
      { id: 'start', type: 'start', name: '开始' },
      { id: 'approve1', type: 'userTask', name: '初审', assignee: { source: 'user', value: 'x' } },
      {
        id: 'cs',
        type: 'countersign',
        name: '会签',
        assignees: ['a', 'b'],
        countersign: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
        reject: { enabled: true, target: 'node', nodeId: 'approve1' },
      },
      { id: 'end', type: 'end', name: '结束' },
    ],
    edges: [
      { from: 'start', to: 'approve1' },
      { from: 'approve1', to: 'cs' },
      { from: 'cs', to: 'end' },
    ],
  };

  it('驳回到指定节点后流程回到该节点并生成新批次待办', () => {
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });
    actTask(flow, instance, instance.tasks[0]!.id, 'x', 'approve');

    const aTask = instance.tasks.find((task) => task.assignee === 'a')!;
    actTask(flow, instance, aTask.id, 'a', 'reject', '材料不全');

    expect(instance.status).toBe('RUNNING');
    expect(instance.currentNodeId).toBe('approve1');
    const reentered = instance.tasks.filter(
      (task) => task.nodeId === 'approve1' && task.status === 'PENDING',
    );
    expect(reentered).toHaveLength(1);
    expect(reentered[0]!.batch).toBe(2);
    expect(instance.logs.some((log) => log.action === 'rewind')).toBe(true);
  });

  it('重新入批后再次进入会签是第 2 批，旧批次待办不再计入', () => {
    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });
    actTask(flow, instance, instance.tasks[0]!.id, 'x', 'approve');
    actTask(flow, instance, instance.tasks.find((t) => t.assignee === 'a')!.id, 'a', 'reject');

    const reentered = instance.tasks.find(
      (task) => task.nodeId === 'approve1' && task.status === 'PENDING',
    )!;
    actTask(flow, instance, reentered.id, 'x', 'approve');

    const csTasks = instance.tasks.filter(
      (task) => task.nodeId === 'cs' && task.status === 'PENDING',
    );
    expect(csTasks).toHaveLength(2);
    expect(csTasks.every((task) => task.batch === 2)).toBe(true);
  });
});

describe('流程引擎：抄送', () => {
  it('抄送节点只留记录、不生成待办、不阻塞流程', () => {
    const flow: FlowDSL = {
      id: 'flow-cc',
      version: 1,
      name: '抄送',
      nodes: [
        { id: 'start', type: 'start', name: '开始' },
        { id: 'cc', type: 'cc', name: '抄送主任', ccTo: [{ source: 'user', value: 'w' }] },
        { id: 'approve', type: 'userTask', name: '审批', assignee: { source: 'user', value: 'x' } },
        { id: 'end', type: 'end', name: '结束' },
      ],
      edges: [
        { from: 'start', to: 'cc' },
        { from: 'cc', to: 'approve' },
        { from: 'approve', to: 'end' },
      ],
    };

    const instance = createInstance(flow, { title: 't', applicant: 'u', formData: {} });

    expect(instance.ccRecords).toHaveLength(1);
    expect(instance.ccRecords[0]!.recipients).toEqual(['w']);
    // 抄送没有生成待办，流程直接停在审批节点
    expect(instance.tasks).toHaveLength(1);
    expect(instance.currentNodeId).toBe('approve');
  });
});

describe('流程引擎：异常路径', () => {
  it('导师驳回：实例变为 REJECTED', () => {
    const instance = start({ days: 3 });
    actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'zhang', 'reject', '理由不充分');
    expect(instance.status).toBe('REJECTED');
  });

  it('不是自己的任务不能处理', () => {
    const instance = start({ days: 3 });
    expect(() => {
      actTask(DEMO_FLOW, instance, instance.tasks[0]!.id, 'li', 'approve');
    }).toThrowError(/不是你/);
  });

  it('同一条任务不能处理两次', () => {
    const instance = start({ days: 3 });
    const task = instance.tasks[0]!;
    actTask(DEMO_FLOW, instance, task.id, 'zhang', 'approve');
    expect(() => {
      actTask(DEMO_FLOW, instance, task.id, 'zhang', 'approve');
    }).toThrowError(/已经处理过/);
  });
});
