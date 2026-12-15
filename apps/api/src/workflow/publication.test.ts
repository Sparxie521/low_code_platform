import { describe, expect, it } from 'vitest';

import { actTask, createInstance } from './engine';
import { readPublication } from './publication';

const payload = {
  name: '采购申请',
  form: {
    schemaVersion: 'v1-draft',
    id: 'purchase',
    name: '采购单',
    fields: [{ name: 'amount', label: '金额', type: 'number' }],
  },
  flow: {
    nodes: [
      { id: 'begin', name: '登记', type: 'start' },
      {
        id: 'supervisor',
        name: '主管审核',
        type: 'userTask',
        assignee: { source: 'user', value: 'supervisor' },
      },
      { id: 'threshold', name: '金额分支', type: 'exclusiveGateway' },
      {
        id: 'finance',
        name: '财务审核',
        type: 'userTask',
        assignee: { source: 'user', value: 'finance' },
      },
      { id: 'finish', name: '归档', type: 'end' },
    ],
    edges: [
      { from: 'begin', to: 'supervisor' },
      { from: 'supervisor', to: 'threshold' },
      { from: 'threshold', to: 'finance', condition: 'amount >= 500' },
      { from: 'threshold', to: 'finish', default: true },
      { from: 'finance', to: 'finish' },
    ],
  },
};

describe('发布自定义审批应用', () => {
  it.each([
    [100, 'COMPLETED'],
    [800, 'RUNNING'],
  ])('金额 %s 走对应分支', (amount, status) => {
    const { form: _form, ...definition } = readPublication(payload);
    const flow = { ...definition, id: 'purchase-publication', version: 1 };
    const instance = createInstance(flow, {
      title: flow.name,
      applicant: 'requester',
      formData: { amount },
    });
    expect(instance.logs[0]?.nodeId).toBe('begin');
    const task = instance.tasks[0]!;
    expect(task.nodeName).toBe('主管审核');
    actTask(flow, instance, task.id, 'supervisor', 'approve');
    expect(instance.status).toBe(status);
    if (status === 'RUNNING') {
      const finance = instance.tasks[1]!;
      expect(finance.nodeName).toBe('财务审核');
      actTask(flow, instance, finance.id, 'finance', 'approve');
      expect(instance.status).toBe('COMPLETED');
    }
  });

  it('发布前拦截循环和未绑定的分支字段', () => {
    const loop = structuredClone(payload);
    loop.flow.edges[4]!.to = 'supervisor';
    expect(() => readPublication(loop)).toThrow('流程不能成环');
    const invalid = structuredClone(payload);
    invalid.flow.edges[2]!.condition = 'days > 7';
    expect(() => readPublication(invalid)).toThrow('分支需使用已绑定的字段');
  });
});
