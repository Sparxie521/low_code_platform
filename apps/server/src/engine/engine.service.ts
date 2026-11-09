import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface DslNode {
  id: string;
  type: string;
  assignees?: string[];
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
        formSnapshot: formData || {},
        status: 'RUNNING',
        currentNode: firstNodeId,
      },
    });

    if (firstNode?.type === 'countersign') {
      const assignees = firstNode.assignees || ['user1', 'user2'];
      for (const person of assignees) {
        await this.prisma.task.create({
          data: {
            instanceId: instance.id,
            nodeId: firstNodeId,
            assignee: person,
          },
        });
      }
    } else {
      await this.prisma.task.create({
        data: {
          instanceId: instance.id,
          nodeId: firstNodeId,
          assignee: 'tutor',
        },
      });
    }
    return instance;
  }

  async getMyTodo(_assignee: string) {
    return this.prisma.task.findMany({ where: { status: 'PENDING' } });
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

    const allTasksForNode = await this.prisma.task.findMany({
      where: { instanceId: task.instanceId, nodeId: task.nodeId },
    });
    const allApproved = allTasksForNode.every((t) => t.status === 'APPROVED');

    if (!allApproved) {
      return { message: '当前人员已同意，等待其他会签人员' };
    }

    const instance = await this.prisma.flowInstance.findUnique({
      where: { id: task.instanceId },
    });
    const flowDef = await this.prisma.flowDefinition.findUnique({
      where: { id: instance!.flowDefId },
    });

    const dsl = flowDef!.dslJson as unknown as Dsl;
    const formData = instance!.formSnapshot as Record<string, unknown>;
    const outEdges = dsl.edges?.filter((e) => e.from === task.nodeId) || [];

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

    const updatedInstance = await this.prisma.flowInstance.update({
      where: { id: task.instanceId },
      data: {
        currentNode: nextNodeId,
        status: nextNodeId === 'end' ? 'COMPLETED' : 'RUNNING',
      },
    });

    if (nextNodeId !== 'end') {
      if (nextNode?.type === 'countersign') {
        const assignees = nextNode.assignees || ['admin'];
        for (const person of assignees) {
          await this.prisma.task.create({
            data: {
              instanceId: task.instanceId,
              nodeId: nextNodeId,
              assignee: person,
            },
          });
        }
      } else {
        await this.prisma.task.create({
          data: {
            instanceId: task.instanceId,
            nodeId: nextNodeId,
            assignee: 'admin',
          },
        });
      }
    }

    return {
      message: '全员通过，流程已流转至下一节点',
      instance: updatedInstance,
    };
  }
}
