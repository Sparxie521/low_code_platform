import { randomUUID } from 'node:crypto';

import { ApiError } from '../common/api-error';
import { evaluateCondition } from './condition';
import type { FlowDSL, FlowNode, RejectTarget, WorkflowInstance, WorkflowTask } from './flow-types';

const MAX_STEPS = 100;

/** 任务动作：同意 / 驳回 / 弃权 */
export type TaskAction = 'approve' | 'reject' | 'abstain';

export interface CreateInstanceInput {
  title: string;
  applicant: string;
  formData: Record<string, unknown>;
}

/**
 * 发起：建实例，从 start 一路推进到第一个需要人处理的节点。
 * 会签节点按 assignees 逐人生成待办（同一批次）。
 */
export function createInstance(flow: FlowDSL, input: CreateInstanceInput): WorkflowInstance {
  const start = flow.nodes.find((node) => node.type === 'start');
  if (!start) throw new ApiError('INVALID_DSL', '流程缺少开始节点');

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
    ccRecords: [],
    nodeBatches: {},
    closedBatches: {},
    createdAt: now,
    updatedAt: now,
  };

  advanceFrom(flow, instance, start.id);
  return instance;
}

/**
 * 处理一个任务。
 *
 * 会签语义（三条硬规则）：
 * 1. 首票等待：all / percentage 模式下第一票不会推进，必须等够条件；
 * 2. 驳回优先：批次内任一人驳回立即判定节点失败，压过其它已同意票；
 * 3. 迟到只记日志：批次关闭后再投票不改变任何状态，只留一条 late-vote 日志。
 */
export function actTask(
  flow: FlowDSL,
  instance: WorkflowInstance,
  taskId: string,
  actor: string,
  action: TaskAction,
  comment?: string,
): WorkflowInstance {
  const now = new Date().toISOString();
  const task = instance.tasks.find((item) => item.id === taskId);
  if (!task) throw new ApiError('TASK_NOT_FOUND', `任务 ${taskId} 不存在`);
  const node = getNode(flow, task.nodeId);

  // 迟到投票：所属批次已经关闭（节点已推进或被驳回离开）→ 只记日志
  if (isBatchClosed(instance, task.nodeId, task.batch)) {
    instance.logs.push({
      at: now,
      nodeId: task.nodeId,
      nodeName: task.nodeName,
      action: 'late-vote',
      actor,
      comment: `迟到投票已忽略（${ACTION_LABEL[action]}）${comment ? `：${comment}` : ''}`,
    });
    if (task.status === 'PENDING') {
      task.status = 'CANCELLED';
      task.updatedAt = now;
    }
    instance.updatedAt = now;
    return instance;
  }

  if (task.status !== 'PENDING') throw new ApiError('TASK_ALREADY_HANDLED', '这条任务已经处理过了');
  if (task.assignee !== actor)
    throw new ApiError('TASK_NOT_ASSIGNEE', `这条任务属于 ${task.assignee}，不是你`);

  task.status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'ABSTAINED';
  task.comment = comment;
  task.updatedAt = now;
  instance.updatedAt = now;
  instance.logs.push({
    at: now,
    nodeId: task.nodeId,
    nodeName: task.nodeName,
    action,
    actor,
    comment,
  });

  if (node.type === 'countersign') {
    return settleCountersign(flow, instance, node, task.batch, now);
  }

  if (action === 'reject') {
    return applyReject(flow, instance, node, now);
  }

  // 普通审批节点弃权：本任务不再阻塞，但也不代表通过，保持当前节点等待人工处理
  if (action === 'abstain') {
    return instance;
  }

  advanceFrom(flow, instance, node.id);
  return instance;
}

/** 会签结算：达标推进 / 驳回或提前未达标失败 / 否则继续等待 */
function settleCountersign(
  flow: FlowDSL,
  instance: WorkflowInstance,
  node: FlowNode,
  batch: number,
  now: string,
): WorkflowInstance {
  const batchTasks = instance.tasks.filter(
    (item) => item.nodeId === node.id && item.batch === batch,
  );
  const total = batchTasks.length;
  const approved = batchTasks.filter((item) => item.status === 'APPROVED').length;
  const rejected = batchTasks.filter((item) => item.status === 'REJECTED').length;
  const pending = batchTasks.filter((item) => item.status === 'PENDING').length;
  const mode = node.countersign?.mode ?? 'all';
  const threshold = node.countersign?.threshold ?? 100;

  // 驳回优先：批次内出现驳回，立即判定节点失败
  if (rejected > 0) {
    closeBatch(instance, node.id, batch);
    logCountersign(instance, node, 'countersign-failed', now, '存在驳回票，一票否决');
    return applyReject(flow, instance, node, now);
  }

  if (mode === 'any') {
    if (approved >= 1) {
      closeBatch(instance, node.id, batch);
      logCountersign(instance, node, 'countersign-done', now, '或签：已有一票同意');
      advanceFrom(flow, instance, node.id);
      return instance;
    }
    if (pending === 0) {
      closeBatch(instance, node.id, batch);
      logCountersign(instance, node, 'countersign-failed', now, '或签：全员弃权/未同意');
      return applyReject(flow, instance, node, now);
    }
    return instance;
  }

  if (mode === 'percentage') {
    // 用精确比值判定，避免四舍五入：3 人 2 票 = 66.666…%
    const ratio = total === 0 ? 0 : (approved * 100) / total;
    if (ratio >= threshold) {
      closeBatch(instance, node.id, batch);
      logCountersign(
        instance,
        node,
        'countersign-done',
        now,
        `比例会签达标：${approved}/${total}=${formatRatio(ratio)}% ≥ ${threshold}%`,
      );
      advanceFrom(flow, instance, node.id);
      return instance;
    }
    // 提前未达标：即使剩余全部同意也够不到阈值
    const maxRatio = total === 0 ? 0 : ((approved + pending) * 100) / total;
    if (maxRatio < threshold || pending === 0) {
      closeBatch(instance, node.id, batch);
      logCountersign(
        instance,
        node,
        'countersign-failed',
        now,
        `比例会签未达标：最多 ${approved + pending}/${total}=${formatRatio(maxRatio)}% < ${threshold}%`,
      );
      return applyReject(flow, instance, node, now);
    }
    return instance;
  }

  // all：全票通过
  if (pending === 0) {
    if (approved === total) {
      closeBatch(instance, node.id, batch);
      logCountersign(instance, node, 'countersign-done', now, '全票通过');
      advanceFrom(flow, instance, node.id);
      return instance;
    }
    closeBatch(instance, node.id, batch);
    logCountersign(instance, node, 'countersign-failed', now, '全票未满足');
    return applyReject(flow, instance, node, now);
  }

  return instance;
}

/**
 * 驳回落地：
 * - 节点未开启驳回配置 → 整单 REJECTED（历史行为，保持不变）；
 * - 开启 → 关闭当前批次、回退到目标节点并开启新批次（重入）。
 */
function applyReject(
  flow: FlowDSL,
  instance: WorkflowInstance,
  node: FlowNode,
  now: string,
): WorkflowInstance {
  const cfg = node.reject;
  if (!cfg?.enabled) {
    instance.status = 'REJECTED';
    instance.currentNodeId = node.id;
    instance.updatedAt = now;
    return instance;
  }

  const targetId = resolveRejectTarget(flow, instance, node, cfg.target, cfg.nodeId);
  if (!targetId || targetId === node.id) {
    instance.status = 'REJECTED';
    instance.currentNodeId = node.id;
    instance.updatedAt = now;
    return instance;
  }

  // 旧批次未处理的任务统一置为取消，避免留下僵尸待办
  for (const task of instance.tasks) {
    if (task.nodeId === node.id && task.status === 'PENDING') {
      task.status = 'CANCELLED';
      task.updatedAt = now;
    }
  }

  const target = getNode(flow, targetId);
  instance.logs.push({
    at: now,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    action: 'rewind',
    actor: 'system',
    comment: `驳回至「${target.name ?? target.id}」，重新入批`,
  });

  instance.status = 'RUNNING';
  instance.currentNodeId = targetId;
  instance.updatedAt = now;
  if (target.type === 'start') {
    // 退回发起人：给申请人建一条待办（补填 / 重新提交），申请人同意后才重新进入第一审批节点
    createTaskBatch(instance, target, [instance.applicant]);
    return instance;
  }
  enterNode(flow, instance, targetId);
  return instance;
}

/** 解析驳回目标节点 id */
function resolveRejectTarget(
  flow: FlowDSL,
  instance: WorkflowInstance,
  node: FlowNode,
  target: RejectTarget,
  configuredNodeId?: string,
): string | null {
  if (target === 'initiator') {
    return flow.nodes.find((item) => item.type === 'start')?.id ?? null;
  }

  const incoming = flow.edges.filter((edge) => edge.to === node.id).map((edge) => edge.from);

  if (target === 'previous') {
    // 取历史上最后实际执行过的直接上游节点，避免网关分叉时选错
    const last = [...instance.logs].reverse().find((log) => incoming.includes(log.nodeId));
    return last?.nodeId ?? incoming[0] ?? null;
  }

  // target === 'node'：设计器已校验必须是上游节点
  if (configuredNodeId && flow.nodes.some((item) => item.id === configuredNodeId)) {
    return configuredNodeId;
  }
  return null;
}

/** 进入指定节点：能停人的节点建待办，其余继续向后推进 */
function enterNode(flow: FlowDSL, instance: WorkflowInstance, nodeId: string): void {
  const node = getNode(flow, nodeId);
  const now = new Date().toISOString();

  if (node.type === 'end') {
    instance.status = 'COMPLETED';
    instance.currentNodeId = node.id;
    instance.updatedAt = now;
    return;
  }

  if (node.type === 'userTask') {
    createTaskBatch(instance, node, [node.assignee?.value ?? 'unassigned']);
    instance.currentNodeId = node.id;
    instance.updatedAt = now;
    return;
  }

  if (node.type === 'countersign') {
    const assignees = node.assignees ?? [];
    if (assignees.length === 0) {
      throw new ApiError('INVALID_DSL', `会签节点「${node.name ?? node.id}」没有配置审批人`);
    }
    createTaskBatch(instance, node, assignees);
    instance.currentNodeId = node.id;
    instance.updatedAt = now;
    return;
  }

  advanceFrom(flow, instance, node.id);
}

/** 从某个节点出发一路推进：网关直接选路，审批节点生成待办后停下 */
function advanceFrom(flow: FlowDSL, instance: WorkflowInstance, fromNodeId: string): void {
  const now = new Date().toISOString();
  // 先算出 from 指向的下一个节点再进入循环，避免把 from 自己再生成一遍待办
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
      // 并行网关本期不做，按排他网关选一条
      const next = pickNext(flow, instance, node);
      if (!next) throw new ApiError('INVALID_DSL', `网关「${node.name ?? node.id}」没有可走的出口`);
      currentId = next;
      continue;
    }

    if (node.type === 'userTask') {
      createTaskBatch(instance, node, [node.assignee?.value ?? 'unassigned']);
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }

    if (node.type === 'countersign') {
      const assignees = node.assignees ?? [];
      if (assignees.length === 0) {
        throw new ApiError('INVALID_DSL', `会签节点「${node.name ?? node.id}」没有配置审批人`);
      }
      createTaskBatch(instance, node, assignees);
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }

    if (node.type === 'cc') {
      recordCc(instance, node, now);
    }

    // start / autoTask / cc：直接往后走
    const next = pickNext(flow, instance, node);
    if (!next) {
      instance.status = 'COMPLETED';
      instance.currentNodeId = node.id;
      instance.updatedAt = now;
      return;
    }
    currentId = next;
  }

  throw new ApiError('INVALID_DSL', '流程推进超过 100 步，疑似成环');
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

/** 记录抄送：只留痕，不生成待办、不阻塞流程 */
function recordCc(instance: WorkflowInstance, node: FlowNode, now: string): void {
  const recipients = [
    ...new Set(
      (node.assignees ?? [])
        .concat(
          (node.ccTo ?? [])
            .filter((item) => item.source === 'user')
            .map((item) => item.value?.trim() ?? ''),
        )
        .filter(Boolean),
    ),
  ];

  instance.ccRecords.push({
    at: now,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    recipients,
  });
  instance.logs.push({
    at: now,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    action: 'cc',
    actor: 'system',
    comment: `抄送 ${recipients.length} 人，无需确认`,
  });
}

/** 每个节点每次进入都是一个新批次；驳回重入即新批次 */
function createTaskBatch(instance: WorkflowInstance, node: FlowNode, assignees: string[]): void {
  const batch = (instance.nodeBatches[node.id] ?? 0) + 1;
  instance.nodeBatches[node.id] = batch;
  for (const assignee of assignees) {
    createTask(instance, node, assignee, batch);
  }
}

function createTask(
  instance: WorkflowInstance,
  node: FlowNode,
  assignee: string,
  batch: number,
): void {
  const now = new Date().toISOString();
  const task: WorkflowTask = {
    id: `TASK-${randomUUID().slice(0, 8)}`,
    instanceId: instance.id,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    assignee,
    status: 'PENDING',
    batch,
    createdAt: now,
    updatedAt: now,
  };
  instance.tasks.push(task);
}

function closeBatch(instance: WorkflowInstance, nodeId: string, batch: number): void {
  const list = instance.closedBatches[nodeId] ?? [];
  if (!list.includes(batch)) list.push(batch);
  instance.closedBatches[nodeId] = list;
  // 批次关闭（通过 / 驳回 / 提前未达标）后，本批次剩余未处理任务统一取消，避免僵尸待办
  const now = new Date().toISOString();
  for (const task of instance.tasks) {
    if (task.nodeId === nodeId && task.batch === batch && task.status === 'PENDING') {
      task.status = 'CANCELLED';
      task.updatedAt = now;
    }
  }
}

function isBatchClosed(instance: WorkflowInstance, nodeId: string, batch: number): boolean {
  return (instance.closedBatches[nodeId] ?? []).includes(batch);
}

function logCountersign(
  instance: WorkflowInstance,
  node: FlowNode,
  action: 'countersign-done' | 'countersign-failed',
  now: string,
  comment: string,
): void {
  instance.logs.push({
    at: now,
    nodeId: node.id,
    nodeName: node.name ?? node.id,
    action,
    actor: 'system',
    comment,
  });
}

/** 百分比展示：最多两位小数，仅用于日志/提示，判定始终用精确比值 */
function formatRatio(ratio: number): string {
  return (Math.round(ratio * 100) / 100).toString();
}

function getNode(flow: FlowDSL, nodeId: string): FlowNode {
  const node = flow.nodes.find((item) => item.id === nodeId);
  if (!node) throw new ApiError('INVALID_DSL', `流程里找不到节点 ${nodeId}`);
  return node;
}

const ACTION_LABEL: Record<TaskAction, string> = {
  approve: '同意',
  reject: '驳回',
  abstain: '弃权',
};

/** 当前节点的字段权限：供运行页按节点控制只读字段 */
export function getCurrentFieldPermissions(flow: FlowDSL, instance: WorkflowInstance) {
  if (!instance.currentNodeId) return [];
  const node = flow.nodes.find((item) => item.id === instance.currentNodeId);
  return node?.fieldPermissions ?? [];
}
