import { Injectable } from '@nestjs/common';

import { DEMO_FLOW, USERS } from './demo-flow';
import { actTask, createInstance } from './engine';
import type { FlowDSL, WorkflowInstance } from './flow-types';

export interface CreateInstanceDto {
  title?: string;
  applicant?: string;
  formData?: Record<string, unknown>;
}

/**
 * 第 6 周的演示级实现：内存存储，重启即清空。
 * D 的 Prisma 合进来后把 Map 换成 repository 即可，接口形状不变。
 */
@Injectable()
export class WorkflowService {
  private readonly instances = new Map<string, WorkflowInstance>();

  getFlow(): FlowDSL {
    return DEMO_FLOW;
  }

  getUsers() {
    return USERS;
  }

  create(dto: CreateInstanceDto): WorkflowInstance {
    const applicant = dto.applicant ?? 'yuhe';
    const formData = dto.formData ?? {};
    const instance = createInstance(DEMO_FLOW, {
      title: dto.title ?? '设备借用申请',
      applicant,
      formData,
    });
    this.instances.set(instance.id, instance);
    return instance;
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
    return actTask(DEMO_FLOW, instance, taskId, actor, action, comment);
  }
}
