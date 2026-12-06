import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';

import { DEMO_FLOW, USERS } from './demo-flow';
import { actTask, createInstance, getCurrentFieldPermissions, type TaskAction } from './engine';
import type { FlowDSL, WorkflowInstance } from './flow-types';

export interface CreateInstanceDto {
  title?: string;
  applicant?: string;
  formData?: Record<string, unknown>;
  /** 可选：外部传入的流程 DSL（来自设计器保存）；不传则用 DEMO_FLOW */
  flow?: FlowDSL;
}

/** 落盘位置：apps/api/data/workflow.json（gitignore 掉，重启后数据还在） */
const DATA_FILE = join(process.cwd(), 'data', 'workflow.json');

/**
 * 演示级实现：内存 + 一个 JSON 文件落盘。
 *
 * 之前只放内存，api 一重启（node --watch 改文件、stop/start）实例就没了，
 * 页面上还留着旧实例，点同意就报「任务不存在」。
 * D 的 Prisma 合进来后把读写换成 repository 即可，接口形状不变。
 */
@Injectable()
export class WorkflowService implements OnModuleInit {
  private readonly instances = new Map<string, WorkflowInstance>();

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
  saveFlow(flow: FlowDSL): FlowDSL {
    // version 每次保存 +1
    const existing = this.flowRegistry.get(flow.id);
    const version = existing ? existing.version + 1 : flow.version ?? 1;
    const saved: FlowDSL = { ...flow, version };
    this.flowRegistry.set(flow.id, saved);
    this.flowSnapshots.set(this.snapshotKey(saved.id, saved.version), saved);
    return saved;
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

  create(dto: CreateInstanceDto): WorkflowInstance {
    const applicant = dto.applicant ?? 'yuhe';
    const formData = dto.formData ?? {};
    // 优先用 dto.flow → 再查注册表 → 兜底 DEMO_FLOW
    let flow: FlowDSL = DEMO_FLOW;
    if (dto.flow) {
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

  private load(): void {
    try {
      if (!existsSync(DATA_FILE)) return;
      const raw = JSON.parse(readFileSync(DATA_FILE, 'utf8')) as {
        instances?: WorkflowInstance[];
      };
      for (const instance of raw.instances ?? []) {
        if (!instance?.id) continue;
        this.instances.set(instance.id, normalizeInstance(instance));
      }
    } catch {
      // 文件损坏就当没有历史数据，别让服务起不来
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(DATA_FILE), { recursive: true });
      writeFileSync(
        DATA_FILE,
        JSON.stringify({ instances: [...this.instances.values()] }, null, 2),
        'utf8',
      );
    } catch {
      // 落盘失败不影响本次演示，内存里还有
    }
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
  ): WorkflowInstance {
    const instance = [...this.instances.values()].find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!instance) throw new Error(`任务 ${taskId} 不存在`);
    // 优先用实例创建时的版本快照，其次最新版本，最后兜底 DEMO_FLOW
    const flow = this.resolveFlow(instance);
    const updated = actTask(flow, instance, taskId, actor, action, comment);
    this.persist();
    return updated;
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
