import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface DslNode {
  id: string;
  type: string;
  assignees?: string[];
  assignee?: { value?: string };
}

interface DslEdge {
  from: string;
  to: string;
  condition?: string;
  default?: boolean;
}

interface Dsl {
  nodes: DslNode[];
  edges: DslEdge[];
}

@Injectable()
export class EngineService {
  constructor(private prisma: PrismaService) {}

  // 核心流转方法
  private async moveToNextNode(
    instanceId: number,
    currentNodeId: string,
    dsl: Dsl,
    formData: Record<string, unknown>,
  ) {
    const outEdges = dsl.edges?.filter((e) => e.from === currentNodeId) || [];

    let nextEdge = outEdges.find((e) => {
      if (!e.condition) return false;
      try {
        const keys = Object.keys(formData);
        const values = Object.values(formData);
        const func = new Function(...keys, `return ${e.condition};`);
        return func(...values) === true;
      } catch {
        return false;
      }
    });

    if (!nextEdge) {
      nextEdge = outEdges.find((e) => e.default === true) || outEdges[0];
    }

    const nextNodeId = nextEdge ? nextEdge.to : 'end';
    const nextNode = dsl.nodes?.find((n) => n.id === nextNodeId);

    if (nextNodeId === 'end') {
      return this.prisma.flowInstance.update({
        where: { id: instanceId },
        data: { currentNode: nextNodeId, status: 'COMPLETED' },
      });
    }

    // 遇网关自动跳过
    if (nextNode?.type === 'exclusiveGateway') {
      return this.moveToNextNode(instanceId, nextNodeId, dsl, formData);
    }

    // 遇抄送(CC)自动跳过，不产生待办，直接走下一节点
    if (nextNode?.type === 'cc' || nextNode?.type === 'copy') {
      console.info(
        `[引擎] 节点 ${nextNodeId} 为抄送节点，自动跳过并记录知会。`,
      );
      return this.moveToNextNode(instanceId, nextNodeId, dsl, formData);
    }

    // 普通节点和会签节点生成待办
    const rawAssignees = nextNode?.assignees ||
      nextNode?.assignee?.value || ['admin'];
    const assignees = Array.isArray(rawAssignees)
      ? rawAssignees
      : [rawAssignees];

    for (const person of assignees) {
      await this.prisma.task.create({
        data: { instanceId, nodeId: nextNodeId, assignee: person },
      });
    }

    return this.prisma.flowInstance.update({
      where: { id: instanceId },
      data: { currentNode: nextNodeId, status: 'RUNNING' },
    });
  }

  async startProcess(flowDefId: number, formData: Record<string, unknown>) {
    const flowDef = await this.prisma.flowDefinition.findUnique({
      where: { id: flowDefId },
    });
    if (!flowDef) throw new BadRequestException('流程定义不存在');

    const dsl = flowDef.dslJson as unknown as Dsl;
    const firstNodeId = dsl.edges?.find((e) => e.from === 'start')?.to || 't1';
    const firstNode = dsl.nodes?.find((n) => n.id === firstNodeId);

    const instance = await this.prisma.flowInstance.create({
      data: {
        flowDefId,
        flowVersion: flowDef.version, // 👈 固化版本号
        formSnapshot: (formData || {}) as never,
        status: 'RUNNING',
        currentNode: firstNodeId,
      },
    });

    const rawAssignees = firstNode?.assignees ||
      firstNode?.assignee?.value || ['tutor'];
    const assignees = Array.isArray(rawAssignees)
      ? rawAssignees
      : [rawAssignees];

    for (const person of assignees) {
      await this.prisma.task.create({
        data: {
          instanceId: instance.id,
          nodeId: firstNodeId,
          assignee: person,
        },
      });
    }
    return instance;
  }

  async getMyTodo(assignee: string) {
    const where: Record<string, string | object> = { status: 'PENDING' };
    if (assignee && assignee !== 'all') {
      where.assignee = assignee;
    }
    return this.prisma.task.findMany({ where });
  }

  async getInstanceDetail(id: number) {
    const instance = await this.prisma.flowInstance.findUnique({
      where: { id },
    });
    const tasks = await this.prisma.task.findMany({
      where: { instanceId: id },
    });
    return { instance, tasks };
  }

  // 转交接口
  async transferTask(taskId: number, targetUser: string) {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new BadRequestException('任务不存在');
    if (task.status !== 'PENDING')
      throw new BadRequestException('只能转交待处理状态的任务');

    // 1. 原任务标记为已转交
    await this.prisma.task.update({
      where: { id: taskId },
      data: { status: 'TRANSFERRED' },
    });

    // 2. 给目标人生成新任务，并记录原审批人
    return this.prisma.task.create({
      data: {
        instanceId: task.instanceId,
        nodeId: task.nodeId,
        assignee: targetUser,
        originAssignee: task.assignee, // 追溯是谁转的
      },
    });
  }

  async approveTask(taskId: number, action: 'APPROVED' | 'REJECTED') {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new BadRequestException('任务不存在');

    const instance = await this.prisma.flowInstance.findUnique({
      where: { id: task.instanceId },
    });
    if (instance?.status !== 'RUNNING') {
      throw new BadRequestException(
        `流程实例已 ${instance?.status}，无法继续审批`,
      );
    }

    await this.prisma.task.update({
      where: { id: taskId },
      data: { status: action },
    });

    if (action === 'REJECTED') {
      await this.prisma.task.updateMany({
        where: { instanceId: task.instanceId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      return this.prisma.flowInstance.update({
        where: { id: task.instanceId },
        data: { status: 'REJECTED' },
      });
    }

    const allTasksForNode = await this.prisma.task.findMany({
      where: { instanceId: task.instanceId, nodeId: task.nodeId },
    });
    const allApproved = allTasksForNode.every((t) => t.status === 'APPROVED');

    if (!allApproved) {
      return { message: '当前人员已同意，等待其他会签人员' };
    }

    const flowDef = await this.prisma.flowDefinition.findUnique({
      where: { id: instance!.flowDefId },
    });
    const dsl = flowDef!.dslJson as unknown as Dsl;
    const formData = instance!.formSnapshot as Record<string, unknown>;

    const updatedInstance = await this.moveToNextNode(
      task.instanceId,
      task.nodeId,
      dsl,
      formData,
    );
    return { message: '节点已通过，流程自动流转', instance: updatedInstance };
  }
}
