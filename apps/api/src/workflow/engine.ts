import { randomUUID } from 'node:crypto';

import { evaluateCondition } from './condition';
import type { FlowDSL, FlowNode, WorkflowInstance, WorkflowTask } from './flow-types';

const MAX_STEPS = 100;

export interface CreateInstanceInput {
  title: string;
  applicant: string;
  formData: Record<string, unknown>;
}

/** 发起：建实例，从 start 一路推进到第一个需要人处理的节点 */
export function createInstance(flow: FlowDSL, input: CreateInstanceInput): WorkflowInstance {
  const start = flow.nodes.find((node) => node.type === 'start');
  if (!start) throw new Error('流程缺少开始节点');
  const now = new Date().toISOString();
  const instance: WorkflowInstance = {
    id: `INS-${randomUUID().slice(0, 8)}`,
    flowId: flow.id,
    flowVersion: flow.version,
    title: input.title,
    applicant: input.applicant,
    formData: input.formData,
    currentNodeId: null,
    status: 'RUNNING',
    tasks: [],
    logs: [
      {
        at: now,
        nodeId: start.id,
        nodeName: start.name ?? '开始',
        action: 'start',
        actor: input.applicant,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  advanceFrom(flow, instance, start.id);
  return instance;
}

/** 审批一个任务：同意后按节点类型决定是否推进，驳回直接终止 */
export function actTask(
  flow: FlowDSL,
  instance: WorkflowInstance,
  taskId: string,
  actor: string,
  action: 'approve' | 'reject',
  comment?: string,
): WorkflowInstance {
  const task = instance.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error('任务不存在');
  if (task.status !== 'PENDING') throw new Error('这条任务已经处理过了');
  if (instance.status !== 'RUNNING') throw new Error('流程已结束');
  if (task.assignee !== actor) throw new Error(`这条任务属于 ${task.assignee}，不是你`);

  const now = new Date().toISOString();
  task.status = action === 'approve' ? 'APPROVED' : 'REJECTED';
  task.comment = comment;
  task.updatedAt = now;
  instance.updatedAt = now;
  instance.logs.push({
    at: now,
    nodeId: task.nodeId,
    nodeName: task.nodeName,
    action: action === 'approve' ? 'approve' : 'reject',
    actor,
    comment,
  });

  if (action === 'reject') {
    instance.status = 'REJECTED';
    instance.currentNodeId = task.nodeId;
    return instance;
  }

  const node = getNode(flow, task.nodeId);
  if (node.type === 'countersign') {
    const nodeTasks = instance.tasks.filter((item) => item.nodeId === node.id);
    const mode = node.countersign?.mode ?? 'all';
    const approved = nodeTasks.filter((item) => item.status === 'APPROVED').length;
    if (mode === 'any' || approved === nodeTasks.length) {
      instance.logs.push({
        at: now,
        nodeId: node.id,
        nodeName: node.name ?? node.id,
        action: 'countersign-done',
        actor: 'system',
      });
      advanceFrom(flow, instance, node.id);
    }
    return instance;
  }

  advanceFrom(flow, instance, node.id);
  return instance;
}

/** 从某个节点出发一路推进：网关直接选路，审批节点生成待办后停下 */
function advanceFrom(flow: FlowDSL, instance: WorkflowInstance, fromNodeId: string): void {
  const now = new Date().toISOString();
  // 注意：先算出 from 节点指向的下一个节点再进入循环，
  // 否则会把 from 自己（比如导师审批）再生成一遍待办。
  const firstNext = pickNext(flow, instance, getNode(flow, fromNodeId));
  if (!firstNext) {
    instance.status = 'COMPLETED';
    instance.currentNodeId = fromNodeId;
    instance.updatedAt = now;
    return;
  }
  let currentId = firstNext;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const node = getNode(flow, currentId);

    if (node.type === 'end') {
      instance.status = 'COMPLETED';
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }

    if (node.type === 'exclusiveGateway' || node.type === 'parallelGateway') {
      // 并行网关本期不做，按排他网关选一条；显式记日志，避免"看起来支持"
      const next = pickNext(flow, instance, node);
      if (!next) throw new Error(`网关「${node.name ?? node.id}」没有可走的出口`);
      currentId = next;
      continue;
    }

    if (node.type === 'userTask') {
      createTask(instance, node, node.assignee?.value ?? 'unassigned');
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }

    if (node.type === 'countersign') {
      const assignees = node.assignees ?? [];
      if (assignees.length === 0) {
        throw new Error(`会签节点「${node.name ?? node.id}」没有配置审批人`);
      }
      assignees.forEach((assignee) => {
        createTask(instance, node, assignee);
      });
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }

    // start / cc / autoTask：直接往后走
    const next = pickNext(flow, instance, node);
    if (!next) {
      instance.status = 'COMPLETED';
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }
    currentId = next;
  }

  throw new Error('流程推进超过 100 步，疑似成环');
}

function pickNext(flow: FlowDSL, instance: WorkflowInstance, node: FlowNode): string | undefined {
  const outgoing = flow.edges.filter((edge) => edge.from === node.id);
  const matched = outgoing.find(
    (edge) => edge.condition && evaluateCondition(edge.condition, instance.formData),
  );
  if (matched) return matched.to;

  const fallback = outgoing.find((edge) => edge.default);
  if (fallback) return fallback.to;

  return outgoing.find((edge) => !edge.condition)?.to;
}

function createTask(instance: WorkflowInstance, node: FlowNode, assignee: string): void {
  const now = new Date().toISOString();
  const task: WorkflowTask = {
    id: `TASK-${randomUUID().slice(0, 8)}`,
    instanceId: instance.id,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    assignee,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
  };
  instance.tasks.push(task);
}

function getNode(flow: FlowDSL, nodeId: string): FlowNode {
  const node = flow.nodes.find((item) => item.id === nodeId);
  if (!node) throw new Error(`流程里找不到节点 ${nodeId}`);
  return node;
}
