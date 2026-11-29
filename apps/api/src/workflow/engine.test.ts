import { describe, expect, it } from 'vitest';

import { DEMO_FLOW } from './demo-flow';
import { actTask, createInstance } from './engine';

function start(formData: Record<string, unknown>) {
  return createInstance(DEMO_FLOW, { title: '设备借用', applicant: 'yuhe', formData });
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
    const pending = instance.tasks.filter((task) => task.status === 'PENDING');
    expect(pending).toHaveLength(2);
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
