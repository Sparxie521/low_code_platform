import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';

import { DEMO_FLOW, USERS } from './demo-flow';
import { actTask, createInstance } from './engine';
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

  /** 注册/保存一个流程定义（供设计器 POST /api/flow-definitions 调用） */
  saveFlow(flow: FlowDSL): FlowDSL {
    // version 每次保存 +1
    const existing = this.flowRegistry.get(flow.id);
    const version = existing ? existing.version + 1 : flow.version ?? 1;
    const saved: FlowDSL = { ...flow, version };
    this.flowRegistry.set(flow.id, saved);
    return saved;
  }

  /** 查流程定义（供 act 时从实例 flowId 找回 DSL） */
  getFlowById(id: string): FlowDSL | undefined {
    return this.flowRegistry.get(id);
  }

  create(dto: CreateInstanceDto): WorkflowInstance {
    const applicant = dto.applicant ?? 'yuhe';
    const formData = dto.formData ?? {};
    // 优先用 dto.flow → 再查注册表 → 兜底 DEMO_FLOW
    let flow: FlowDSL = DEMO_FLOW;
    if (dto.flow) {
      flow = dto.flow;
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
        if (instance?.id) this.instances.set(instance.id, instance);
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
        const nodeTasks = instance.tasks.filter((item) => item.nodeId === task.nodeId);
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
    action: 'approve' | 'reject',
    comment?: string,
  ): WorkflowInstance {
    const instance = [...this.instances.values()].find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!instance) throw new Error(`任务 ${taskId} 不存在`);
    // 从实例的 flowId 找回对应的 DSL；没有就兜底 DEMO_FLOW
    const flow = this.flowRegistry.get(instance.flowId) ?? DEMO_FLOW;
    const updated = actTask(flow, instance, taskId, actor, action, comment);
    this.persist();
    return updated;
  }
}
