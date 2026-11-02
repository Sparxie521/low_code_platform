import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EngineService {
  constructor(private prisma: PrismaService) {}

  // POST /instance (发起申请，存快照)
  async startProcess(flowDefId: number, formData: any) {
    const instance = await this.prisma.flowInstance.create({
      data: {
        flowDefId,
        formSnapshot: formData || {}, // 核心：数据快照
        status: 'RUNNING',
        currentNode: 't1',
      },
    });
    // 生成第一个任务
    await this.prisma.task.create({
      data: { instanceId: instance.id, nodeId: 't1', assignee: 'tutor' },
    });
    return instance;
  }

  // GET /my-todo (拉取待办)
  async getMyTodo(assignee: string) {
    return this.prisma.task.findMany({ where: { status: 'PENDING' } });
  }

  // GET /instance/:id (详情页)
  async getInstanceDetail(id: number) {
    const instance = await this.prisma.flowInstance.findUnique({ where: { id } });
    const tasks = await this.prisma.task.findMany({ where: { instanceId: id } });
    return { instance, tasks };
  }

  // POST /task/:id/act (会签聚合审批)
  async approveTask(taskId: number, action: 'APPROVED' | 'REJECTED') {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new BadRequestException('任务不存在');

    // 1. 更新当前任务状态
    await this.prisma.task.update({ where: { id: taskId }, data: { status: action } });

    // 2. 一票否决：只要有驳回，实例直接死掉
    if (action === 'REJECTED') {
      return this.prisma.flowInstance.update({
        where: { id: task.instanceId },
        data: { status: 'REJECTED' },
      });
    }

    // 3. 会签聚合逻辑：检查同一节点下是不是所有人都批了
    const allTasksForNode = await this.prisma.task.findMany({
      where: { instanceId: task.instanceId, nodeId: task.nodeId },
    });

    const allApproved = allTasksForNode.every((t) => t.status === 'APPROVED');

    if (allApproved) {
      // 全员通过，流转到下一节点
      const instance = await this.prisma.flowInstance.update({
        where: { id: task.instanceId },
        data: { currentNode: 'cs1' },
      });
      return { message: '全员通过，流程推进', instance };
    } else {
      return { message: '当前人员已同意，等待其他会签人员' };
    }
  }
}
