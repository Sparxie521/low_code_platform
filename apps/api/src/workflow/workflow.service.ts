import { randomUUID } from 'node:crypto';
import { readPublication } from './publication';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ApiError } from '../common/api-error';
import { DEMO_FLOW, USERS } from './demo-flow';
import { conditionField } from './condition';
import { actTask, createInstance, getCurrentFieldPermissions, type TaskAction } from './engine';
import type { FlowDSL, WorkflowInstance } from './flow-types';

export interface CreateInstanceDto {
  flowId?: string;
  title?: string;
  applicant?: string;
  formData?: Record<string, unknown>;
  /** 可选：外部传入的流程 DSL（来自设计器保存）；不传则用 DEMO_FLOW */
  flow?: FlowDSL;
}

/**
 * 落盘位置：apps/api/data/workflow.json（gitignore 掉，重启后数据还在）。
 * 单测可用 WORKFLOW_DATA_FILE 指到临时文件，避免污染本地演示数据。
 */
function dataFile(): string {
  return process.env.WORKFLOW_DATA_FILE ?? join(process.cwd(), 'data', 'workflow.json');
}

/**
 * 演示级实现：内存 + 一个 JSON 文件落盘。
 *
 * 之前只放内存，api 一重启（node --watch 改文件、stop/start）实例就没了，
 * 页面上还留着旧实例，点同意就报「任务不存在」。
 * D 的 Prisma 合进来后把读写换成 repository 即可，接口形状不变。
 */
interface PublishedApp {
  flow: FlowDSL;
  form: Record<string, unknown>;
}

@Injectable()
export class WorkflowService implements OnModuleInit {
  private readonly instances = new Map<string, WorkflowInstance>();

  /** 调试流程数据独立保存在内存，不进入正式实例文件。 */
  private readonly debugInstances = new Map<string, WorkflowInstance>();
  private readonly debugFlows = new Map<string, FlowDSL>();

  private readonly publications = new Map<string, PublishedApp>();

  /** 幂等键缓存：相同的 client-mutation-id / 请求键只生效一次（ST-01 / ST-02） */
  private readonly idempotency = new Map<string, unknown>();

  private remember<T>(scope: string, key: string | undefined, run: () => T): T {
    if (!key) return run();
    const cacheKey = `${scope}:${key}`;
    if (this.idempotency.has(cacheKey)) return this.idempotency.get(cacheKey) as T;
    const result = run();
    this.idempotency.set(cacheKey, result);
    return result;
  }

  listPublications() {
    return [...this.publications.values()].reverse().map(({ flow, form }) => ({
      id: flow.id,
      name: flow.name,
      form,
      approvers: [
        ...new Set(
          flow.nodes.flatMap((node) =>
            node.assignee?.value ? [node.assignee.value] : (node.assignees ?? []),
          ),
        ),
      ],
    }));
  }

  publish(input: unknown, requestKey?: string) {
    return this.remember('publish', requestKey, () => {
      const { form, name, nodes, edges } = readPublication(input);
      const id = randomUUID();
      this.publications.set(id, { form, flow: { id, name, version: 1, nodes, edges } });
      try {
        this.persist();
      } catch (error) {
        this.publications.delete(id);
        throw error;
      }
      return { id, name };
    });
  }

  onModuleInit(): void {
    this.load();
  }

  getFlow(): FlowDSL {
    return DEMO_FLOW;
  }

  getUsers() {
    return USERS;
  }

  /** 可选的外部 flow 注册表（设计器保存后可 POST 进来，create 时按 flow.id 查） */
  private readonly flowRegistry = new Map<string, FlowDSL>();

  /**
   * 版本快照：key = `${id}@${version}`。
   * 实例创建时固定写入，之后即使流程重新发布，旧实例仍按自己的快照流转。
   */
  private readonly flowSnapshots = new Map<string, FlowDSL>();

  private snapshotKey(id: string, version: number): string {
    return `${id}@${version}`;
  }

  /** 注册/保存一个流程定义（供设计器 POST /api/flow-definitions 调用） */
  saveFlow(flow: FlowDSL, requestKey?: string): FlowDSL {
    return this.remember('save-flow', requestKey, () => {
      // 条件表达式静态校验：非法条件不允许保存（NFT-01）
      for (const edge of flow.edges ?? []) {
        if (
          edge.condition !== undefined &&
          (conditionField(edge.condition) === undefined || !String(edge.condition).trim())
        ) {
          throw new ApiError('INVALID_DSL', `条件表达式无效：${String(edge.condition)}`, [
            { field: 'edges', reason: '仅支持「字段 比较 值」形式的安全条件' },
          ]);
        }
      }
      // version 每次保存 +1
      const existing = this.flowRegistry.get(flow.id);
      const version = existing ? existing.version + 1 : (flow.version ?? 1);
      const saved: FlowDSL = { ...flow, version };
      this.flowRegistry.set(flow.id, saved);
      this.flowSnapshots.set(this.snapshotKey(saved.id, saved.version), saved);
      this.persist();
      return saved;
    });
  }

  /** 查流程定义（取最新版本） */
  getFlowById(id: string): FlowDSL | undefined {
    return this.flowRegistry.get(id);
  }

  /** 按实例的 flowId + flowVersion 取运行快照，取不到再退回最新版本 */
  private resolveFlow(instance: WorkflowInstance): FlowDSL {
    return (
      this.flowSnapshots.get(this.snapshotKey(instance.flowId, instance.flowVersion)) ??
      this.flowRegistry.get(instance.flowId) ??
      DEMO_FLOW
    );
  }

  create(dto: CreateInstanceDto, requestKey?: string): WorkflowInstance {
    return this.remember('create', requestKey, () => this.createUncached(dto));
  }

  private createUncached(dto: CreateInstanceDto): WorkflowInstance {
    const applicant = dto.applicant ?? 'yuhe';
    const formData = dto.formData ?? {};
    // 优先用 dto.flow → 再查注册表 → 兜底 DEMO_FLOW
    let flow: FlowDSL = DEMO_FLOW;
    if (dto.flowId !== undefined) {
      const published = this.publications.get(dto.flowId);
      if (!published) throw new ApiError('FLOW_NOT_FOUND', '已发布应用不存在');
      flow = published.flow;
    } else if (dto.flow) {
      flow = dto.flow;
    }
    // 关键：把本次使用的流程按版本存成快照，act 时才找得到节点
    this.flowSnapshots.set(this.snapshotKey(flow.id, flow.version), flow);
    if (!this.flowRegistry.has(flow.id)) {
      this.flowRegistry.set(flow.id, flow);
    }
    const instance = createInstance(flow, {
      title: dto.title ?? '设备借用申请',
      applicant,
      formData,
    });
    this.instances.set(instance.id, instance);
    this.persist();
    return instance;
  }

  createDebug(dto: CreateInstanceDto): WorkflowInstance {
    if (!dto.flow) throw new ApiError('VALIDATION_FAILED', '调试必须提供流程定义');
    const flow = dto.flow;
    const instance = createInstance(flow, {
      title: dto.title ?? `调试-${flow.name}`,
      applicant: dto.applicant ?? 'debug',
      formData: dto.formData ?? {},
    });
    this.debugInstances.set(instance.id, instance);
    this.debugFlows.set(instance.id, flow);
    return instance;
  }

  actDebug(
    taskId: string,
    actor: string,
    action: TaskAction,
    comment?: string,
  ) {
    const instance = [...this.debugInstances.values()].find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!instance) throw new ApiError('TASK_NOT_FOUND', `调试任务 ${taskId} 不存在`);
    return actTask(
      this.debugFlows.get(instance.id)!,
      instance,
      taskId,
      actor,
      action,
      comment,
    );
  }

  listDebug() {
    return [...this.debugInstances.values()];
  }

  private load(): void {
    try {
      const file = dataFile();
      if (!existsSync(file)) return;
      const raw = JSON.parse(readFileSync(file, 'utf8')) as {
        instances?: WorkflowInstance[];
        publications?: PublishedApp[];
        definitions?: FlowDSL[];
        snapshots?: FlowDSL[];
      };
      for (const app of raw.publications ?? []) this.publications.set(app.flow.id, app);
      for (const flow of raw.definitions ?? []) this.flowRegistry.set(flow.id, flow);
      for (const flow of raw.snapshots ?? []) {
        this.flowSnapshots.set(this.snapshotKey(flow.id, flow.version), flow);
      }
      for (const instance of raw.instances ?? []) {
        if (!instance?.id) continue;
        this.instances.set(instance.id, normalizeInstance(instance));
      }
    } catch {
      // 文件损坏就当没有历史数据，别让服务起不来
    }
  }

  private persist(): void {
    const file = dataFile();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file + '.tmp',
      JSON.stringify(
        {
          instances: [...this.instances.values()],
          publications: [...this.publications.values()],
          definitions: [...this.flowRegistry.values()],
          snapshots: [...this.flowSnapshots.values()],
        },
        null,
        2,
      ),
      'utf8',
    );
    renameSync(file + '.tmp', file);
  }

  list(): WorkflowInstance[] {
    return [...this.instances.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  get(id: string): WorkflowInstance {
    const instance = this.instances.get(id);
    if (!instance) throw new Error(`实例 ${id} 不存在`);
    return instance;
  }

  /** 某个人的待办：任务 + 实例摘要拼在一起，前端待办页直接用 */
  myTodo(user: string) {
    const items: Array<{
      taskId: string;
      instanceId: string;
      title: string;
      nodeName: string;
      applicant: string;
      formData: Record<string, unknown>;
      countersign?: { approved: number; total: number };
      createdAt: string;
    }> = [];

    for (const instance of this.instances.values()) {
      if (instance.status !== 'RUNNING') continue;
      for (const task of instance.tasks) {
        if (task.status !== 'PENDING' || task.assignee !== user) continue;
        // 只统计当前批次，驳回重入后的旧批次不再计入 n/m
        const nodeTasks = instance.tasks.filter(
          (item) => item.nodeId === task.nodeId && item.batch === task.batch,
        );
        const isCountersign = nodeTasks.length > 1;
        items.push({
          taskId: task.id,
          instanceId: instance.id,
          title: instance.title,
          nodeName: task.nodeName,
          applicant: instance.applicant,
          formData: instance.formData,
          countersign: isCountersign
            ? {
                approved: nodeTasks.filter((item) => item.status === 'APPROVED').length,
                total: nodeTasks.length,
              }
            : undefined,
          createdAt: task.createdAt,
        });
      }
    }

    return items;
  }

  act(
    taskId: string,
    actor: string,
    action: TaskAction,
    comment?: string,
    formDataPatch?: Record<string, unknown>,
  ): WorkflowInstance {
    const instance = [...this.instances.values()].find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!instance) throw new ApiError('TASK_NOT_FOUND', `任务 ${taskId} 不存在`);
    // 优先用实例创建时的版本快照，其次最新版本，最后兜底 DEMO_FLOW
    const flow = this.resolveFlow(instance);
    const task = instance.tasks.find((item) => item.id === taskId);

    // 字段权限（FT-06）：当前节点的只读 / 隐藏字段，服务端拒绝修改；其余字段允许审批人修改并保存
    if (task && formDataPatch && typeof formDataPatch === 'object') {
      const node = flow.nodes.find((item) => item.id === task.nodeId);
      const permissions = new Map((node?.fieldPermissions ?? []).map((item) => [item.field, item]));
      const rejected: { field: string; reason: string }[] = [];
      for (const [field, value] of Object.entries(formDataPatch)) {
        if (sameValue(value, instance.formData[field])) continue;
        const permission = permissions.get(field);
        if (permission?.readonly === true) {
          rejected.push({ field, reason: '当前节点只读字段，不能修改' });
        } else if (permission?.hidden === true) {
          rejected.push({ field, reason: '当前节点隐藏字段，不能修改' });
        }
      }
      if (rejected.length > 0) {
        throw new ApiError('FORBIDDEN', '越权修改字段被拒绝', rejected);
      }
      for (const [field, value] of Object.entries(formDataPatch)) {
        if (!sameValue(value, instance.formData[field])) {
          instance.formData[field] = value;
        }
      }
    }

    const updated = actTask(flow, instance, taskId, actor, action, comment);
    this.persist();
    return updated;
  }

  /** 已办：本人处理过的任务（同意 / 驳回 / 弃权），按处理时间倒序 */
  myDone(user: string) {
    const items: Array<{
      taskId: string;
      instanceId: string;
      title: string;
      nodeName: string;
      status: 'APPROVED' | 'REJECTED' | 'ABSTAINED';
      comment?: string;
      handledAt: string;
      instanceStatus: WorkflowInstance['status'];
    }> = [];

    for (const instance of this.instances.values()) {
      for (const task of instance.tasks) {
        if (task.assignee !== user) continue;
        if (
          task.status !== 'APPROVED' &&
          task.status !== 'REJECTED' &&
          task.status !== 'ABSTAINED'
        ) {
          continue;
        }
        items.push({
          taskId: task.id,
          instanceId: instance.id,
          title: instance.title,
          nodeName: task.nodeName,
          status: task.status,
          comment: task.comment,
          handledAt: task.updatedAt,
          instanceStatus: instance.status,
        });
      }
    }

    return items.sort((a, b) => (a.handledAt < b.handledAt ? 1 : -1));
  }

  /**
   * 转交：把待办改派给另一位用户，复用原任务（不新建），留一条 transfer 日志。
   * 代理到期 / 退回等完整策略由 D 的账号模块负责，这里先给运行页可用的最小实现。
   */
  transfer(taskId: string, actor: string, toUser: string, comment?: string): WorkflowInstance {
    if (!toUser) {
      throw new ApiError('VALIDATION_FAILED', '缺少转交对象', [
        { field: 'toUser', reason: '必填' },
      ]);
    }
    if (toUser === actor) {
      throw new ApiError('VALIDATION_FAILED', '不能转交给自己', [
        { field: 'toUser', reason: '必须选择其他用户' },
      ]);
    }
    if (!USERS.some((user) => user.id === toUser)) {
      throw new ApiError('VALIDATION_FAILED', `未知用户 ${toUser}`, [
        { field: 'toUser', reason: '用户不存在' },
      ]);
    }

    const instance = [...this.instances.values()].find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!instance) throw new ApiError('TASK_NOT_FOUND', `任务 ${taskId} 不存在`);
    const task = instance.tasks.find((item) => item.id === taskId);
    if (!task) throw new ApiError('TASK_NOT_FOUND', `任务 ${taskId} 不存在`);
    if (task.status !== 'PENDING') {
      throw new ApiError('TASK_ALREADY_HANDLED', '这条任务已经处理过了');
    }
    if (task.assignee !== actor) {
      throw new ApiError('TASK_NOT_ASSIGNEE', `这条任务属于 ${task.assignee}，不是你`);
    }

    const now = new Date().toISOString();
    task.transferredFrom = actor;
    task.assignee = toUser;
    task.updatedAt = now;
    instance.updatedAt = now;
    instance.logs.push({
      at: now,
      nodeId: task.nodeId,
      nodeName: task.nodeName,
      action: 'transfer',
      actor,
      comment: `转交给 ${toUser}${comment ? `：${comment}` : ''}`,
    });
    this.persist();
    return instance;
  }

  /**
   * 实例详情：附带当前节点的字段权限，运行页据此置灰只读字段。
   * 抄送记录已随实例返回（ccRecords），前端只展示、不需要确认。
   */
  detail(id: string) {
    const instance = this.get(id);
    const flow = this.resolveFlow(instance);
    return {
      ...instance,
      fieldPermissions: getCurrentFieldPermissions(flow, instance),
    };
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** 兼容旧落盘数据：补齐本版本新增的批次 / 抄送字段 */
function normalizeInstance(instance: WorkflowInstance): WorkflowInstance {
  const normalized: WorkflowInstance = {
    ...instance,
    ccRecords: instance.ccRecords ?? [],
    nodeBatches: instance.nodeBatches ?? {},
    closedBatches: instance.closedBatches ?? {},
    tasks: (instance.tasks ?? []).map((task) => ({
      ...task,
      batch: task.batch ?? 1,
    })),
  };
  return normalized;
}
