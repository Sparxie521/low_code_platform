import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EngineService {
  constructor(private prisma: PrismaService) {}

  async startProcess(flowDefId: number, formData: any) {
    const safeFormData = formData || {};

    // 1. 创建流程实例
    const instance = await this.prisma.flowInstance.create({
      data: {
        flowDefId: flowDefId || 1,
        formData: safeFormData,
        status: 'RUNNING',
        currentNode: 't1',
      },
    });

    // 2. 生成第一个任务
    const task = await this.prisma.task.create({
      data: {
        instanceId: instance.id,
        nodeId: 't1',
        assignee: 'tutor',
      },
    });

    // 3. 把 task 也返回出去，方便前端/测试拿 ID
    return { instance, task };
  } // 👈 刚才就是少写了这个大括号！

  async approveTask(taskId: number, action: 'APPROVED' | 'REJECTED') {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new BadRequestException('任务不存在');

    await this.prisma.task.update({
      where: { id: taskId },
      data: { status: action },
    });

    if (action === 'REJECTED') {
      return this.prisma.flowInstance.update({
        where: { id: task.instanceId },
        data: { status: 'REJECTED' },
      });
    }

    const instance = await this.prisma.flowInstance.findUnique({ where: { id: task.instanceId } });
    const formData: any = instance?.formData;

    // 排他网关核心逻辑：大于 5 万走 t2，否则走 cs1
    let nextNode = 'cs1';
    if (formData && formData.value > 50000) {
      nextNode = 't2';
    }

    await this.prisma.flowInstance.update({
      where: { id: task.instanceId },
      data: { currentNode: nextNode },
    });

    return this.prisma.task.create({
      data: {
        instanceId: task.instanceId,
        nodeId: nextNode,
        assignee: nextNode === 't2' ? 'dept_leader' : 'lab_admin',
      },
    });
  }
}
