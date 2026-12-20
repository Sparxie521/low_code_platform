import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_FLOW } from './demo-flow';
import { WorkflowService } from './workflow.service';

let service: WorkflowService;

beforeAll(() => {
  // 单测写临时文件，别污染本地演示数据
  process.env.WORKFLOW_DATA_FILE = join(mkdtempSync(join(tmpdir(), 'wf-')), 'workflow.json');
  service = new WorkflowService();
});

afterAll(() => {
  delete process.env.WORKFLOW_DATA_FILE;
});

function createInstance(days = 10) {
  return service.create({
    title: '设备借用申请',
    applicant: 'applicant',
    formData: { days, device: '示波器' },
  });
}

describe('myDone：已办列表', () => {
  it('刚发起的实例对审批人来说是待办，不是已办', () => {
    createInstance(3);
    expect(service.myDone('zhang')).toEqual([]);
  });

  it('审批后进入已办，带节点名和结论', () => {
    const instance = service.create({
      title: '已办测试',
      applicant: 'applicant',
      formData: { days: 3 },
    });
    const task = instance.tasks[0]!;
    service.act(task.id, 'zhang', 'approve', '同意');

    const done = service.myDone('zhang');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({
      taskId: task.id,
      instanceId: instance.id,
      status: 'APPROVED',
      comment: '同意',
    });
    // 别人看不到他的已办
    expect(service.myDone('li')).toEqual([]);
  });
});

describe('transfer：转交', () => {
  it('转交后任务归属变化，原审批人看不到待办，新人能看到', () => {
    const instance = service.create({
      title: '转交测试',
      applicant: 'applicant',
      formData: { days: 3 },
    });
    const task = instance.tasks[0]!;

    service.transfer(task.id, 'zhang', 'wang', '我先忙');

    expect(service.myTodo('zhang').filter((item) => item.instanceId === instance.id)).toHaveLength(
      0,
    );
    const wangTodo = service.myTodo('wang').filter((item) => item.instanceId === instance.id);
    expect(wangTodo).toHaveLength(1);

    const detail = service.detail(instance.id);
    const moved = detail.tasks.find((item) => item.id === task.id)!;
    expect(moved.assignee).toBe('wang');
    expect(moved.transferredFrom).toBe('zhang');
    expect(detail.logs.some((log) => log.action === 'transfer')).toBe(true);
  });

  it('不能转给自己、不能转给不存在的人', () => {
    const instance = service.create({
      title: '转交校验',
      applicant: 'applicant',
      formData: { days: 3 },
    });
    const task = instance.tasks[0]!;
    expect(() => service.transfer(task.id, 'zhang', 'zhang')).toThrowError(/不能转交给自己/);
    expect(() => service.transfer(task.id, 'zhang', 'nobody')).toThrowError(/未知用户/);
  });

  it('不是本人的任务不能转交，已处理的任务不能再转交', () => {
    const instance = service.create({
      title: '转交权限',
      applicant: 'applicant',
      formData: { days: 3 },
    });
    const task = instance.tasks[0]!;
    expect(() => service.transfer(task.id, 'li', 'wang')).toThrowError(/不是你/);

    service.act(task.id, 'zhang', 'approve');
    expect(() => service.transfer(task.id, 'zhang', 'wang')).toThrowError(/已经处理过/);
  });
});

describe('弃权：会签节点', () => {
  it('弃权记为 ABSTAINED，不推进，也不占同意票', () => {
    const instance = createInstance(10);
    const tutorTask = instance.tasks[0]!;
    service.act(tutorTask.id, 'zhang', 'approve');

    const liTask = instance.tasks.find(
      (item) => item.assignee === 'li' && item.status === 'PENDING',
    )!;
    service.act(liTask.id, 'li', 'abstain', '不参与');

    const detail = service.detail(instance.id);
    expect(detail.status).toBe('RUNNING');
    expect(detail.tasks.find((item) => item.id === liTask.id)?.status).toBe('ABSTAINED');
    // 会签进度里弃权不算同意
    const todo = service.myTodo('wang').find((item) => item.instanceId === instance.id);
    expect(todo?.countersign?.approved).toBe(0);
    expect(todo?.countersign?.total).toBe(3);
  });
});

describe('字段权限', () => {
  it('实例详情带当前节点的 fieldPermissions', () => {
    const instance = service.create({
      title: '权限',
      applicant: 'applicant',
      formData: { days: 3 },
    });
    const detail = service.detail(instance.id);
    // DEMO_FLOW 的导师审批节点把 reason 设为只读
    expect(detail.fieldPermissions).toContainEqual({ field: 'reason', readonly: true });
    expect(DEMO_FLOW.id).toBe(instance.flowId);
  });
});
