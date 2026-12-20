import { safeEvaluate } from '@lowcode/expression';
import { Injectable } from '@nestjs/common';
import { Prisma, type Task } from '@prisma/client';

import { AccountsService } from '../accounts/accounts.service';
import { DelegationsService } from '../accounts/delegations.service';
import { TransfersService } from '../accounts/transfers.service';
import { ApiError } from '../common/api-error';
import { assertValidFlowDsl } from '../common/dsl-validator';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';

interface DslNode {
  reject?: {
    enabled: boolean;
    target: 'initiator' | 'previous' | 'node';
    nodeId?: string;
  };
  fieldPermissions?: Array<{
    field: string;
    readonly?: boolean;
    hidden?: boolean;
  }>;
  id: string;
  type: string;
  name?: string;
  assignees?: string[];
  assignee?: { source?: string; value?: string };
  countersign?: {
    policy?: {
      mode?: string;
      percent?: number;
      threshold?: number;
      rejectPolicy?: string;
    };
  };
}

interface DslEdge {
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  condition?: string;
  default?: boolean;
}

interface Dsl {
  nodes: DslNode[];
  edges: DslEdge[];
}

interface StartOptions {
  clientMutationId?: string;
  actorId?: string;
  appKey?: string;
}

interface ActOptions {
  formData?: Record<string, unknown>;
  comment?: string;
  actorId?: string;
  clientMutationId?: string;
}

interface TransferOptions {
  fromUser?: string;
  reason?: string;
}

@Injectable()
export class EngineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly delegations: DelegationsService,
    private readonly transfers: TransfersService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ==========================================
  // 核心流转（支持递归跳过网关和抄送、支持事务）
  // ==========================================
  private async moveToNextNode(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    instanceId: number,
    currentNodeId: string,
    dsl: Dsl,
    formData: Record<string, unknown>,
    nodeBatches: Record<string, number>,
    closedBatches?: Record<string, number[]>,
  ) {
    const outEdges = (dsl.edges || []).filter(
      (e) => this.edgeFrom(e) === currentNodeId,
    );

    let nextEdge = outEdges.find(
      (edge) =>
        Boolean(edge.condition) &&
        safeEvaluate(edge.condition!, formData) === true,
    );

    if (!nextEdge) {
      nextEdge =
        outEdges.find((e) => e.default === true) ||
        outEdges.find((e) => !e.condition);
    }

    const nextNodeId = nextEdge ? this.edgeTo(nextEdge) : undefined;
    const nextNode = nextNodeId
      ? (dsl.nodes || []).find((n) => n.id === nextNodeId)
      : undefined;

    if (
      !nextNodeId ||
      !nextNode ||
      nextNode.type === 'end' ||
      nextNodeId === 'end'
    ) {
      return tx.flowInstance.update({
        where: { id: instanceId },
        data: {
          currentNode: nextNode?.id ?? 'end',
          status: 'COMPLETED',
          finishedAt: new Date(),
          closedBatches,
        },
      });
    }

    if (nextNode.type === 'exclusiveGateway' || nextNode.type === 'condition') {
      return this.moveToNextNode(
        tx,
        instanceId,
        nextNodeId,
        dsl,
        formData,
        nodeBatches,
        closedBatches,
      );
    }

    if (nextNode.type === 'cc' || nextNode.type === 'copy') {
      const ccAssignees = nextNode.assignees || ['admin'];
      const instance = await tx.flowInstance.findUnique({
        where: { id: instanceId },
      });
      const currentCc =
        (instance?.ccRecords as unknown as Array<Record<string, unknown>>) ||
        [];
      currentCc.push({
        at: new Date().toISOString(),
        nodeId: nextNodeId,
        nodeName: nextNode.name || '抄送节点',
        recipients: ccAssignees,
      });
      await tx.flowInstance.update({
        where: { id: instanceId },
        data: { ccRecords: currentCc as never, currentNode: nextNodeId },
      });
      return this.moveToNextNode(
        tx,
        instanceId,
        nextNodeId,
        dsl,
        formData,
        nodeBatches,
        closedBatches,
      );
    }

    return this.openApprovalNode(
      tx,
      instanceId,
      nextNode,
      nodeBatches,
      closedBatches,
    );
  }

  private async openApprovalNode(
    tx: Pick<
      PrismaService,
      'flowInstance' | 'task' | 'user' | 'assigneeSource'
    >,
    instanceId: number,
    node: DslNode,
    nodeBatches: Record<string, number>,
    closedBatches?: Record<string, number[]>,
  ) {
    const nextNodeId = node.id;
    const configured = node.assignee;
    const rawAssignees =
      configured?.value &&
      ['role', 'department', 'catalog'].includes(configured.source ?? '')
        ? await this.resolveApprovalAssignee(
            tx,
            configured.source!,
            configured.value,
          )
        : node.assignees || configured?.value || ['admin'];
    const assignees = [
      ...new Set(Array.isArray(rawAssignees) ? rawAssignees : [rawAssignees]),
    ];

    const newBatch = (nodeBatches[nextNodeId] || 0) + 1;
    const nextBatches = { ...nodeBatches, [nextNodeId]: newBatch };

    await tx.flowInstance.update({
      where: { id: instanceId },
      data: {
        currentNode: nextNodeId,
        status: 'RUNNING',
        nodeBatches: nextBatches,
        closedBatches,
      },
    });

    if (assignees.length) {
      await tx.task.createMany({
        data: assignees.map((assignee) => ({
          instanceId,
          nodeId: nextNodeId,
          batch: newBatch,
          assignee,
        })),
      });
    }

    return { message: '流转成功', nextNodeId };
  }

  private async resolveApprovalAssignee(
    tx: Pick<PrismaService, 'user' | 'assigneeSource'>,
    source: string,
    value: string,
  ) {
    const user =
      source === 'catalog'
        ? (
            await tx.assigneeSource.findUnique({
              where: { code: value },
              include: { user: true },
            })
          )?.user
        : await tx.user.findFirst({
            where: {
              status: 'ACTIVE',
              ...(source === 'role'
                ? { role: value }
                : { department: { code: value } }),
            },
            orderBy: { id: 'asc' },
          });
    if (user?.status !== 'ACTIVE') {
      throw new ApiError('VALIDATION_ERROR', '审批人来源没有匹配到有效用户', [
        { field: 'assignee', reason: value },
      ]);
    }
    return user.username;
  }

  // ==========================================
  // 发起申请：优先使用最新发布快照，旧实例固定启动快照
  // ==========================================
  async startProcess(
    flowDefId: number,
    formData: Record<string, unknown>,
    options: StartOptions = {},
  ) {
    const actor = await this.accounts.requireUser(options.actorId);
    return this.idempotency.run({
      key: options.clientMutationId,
      scope: 'instance.start',
      body: { flowDefId, formData: formData ?? {}, actorId: actor.username },
      execute: async (tx) => {
        const flowDef = await tx.flowDefinition.findUnique({
          where: { id: flowDefId },
        });
        if (!flowDef) throw new ApiError('FLOW_NOT_FOUND');

        const appKey = options.appKey?.trim() || `flow:${flowDefId}`;
        const pointer = await tx.appPointer.findUnique({ where: { appKey } });
        const published = pointer
          ? await tx.publishedVersion.findUnique({
              where: { id: pointer.publishedVersionId },
            })
          : null;
        const dsl = (published?.flowSnapshot ??
          flowDef.dslJson) as unknown as Dsl;
        assertValidFlowDsl(dsl);

        if (published) {
          this.assertRequiredFields(published.formSnapshot, formData ?? {});
        }

        const firstNodeId =
          (dsl.edges || []).find((e) => this.edgeFrom(e) === 'start')?.to ||
          't1';
        const firstEdges = dsl.edges.filter(
          (edge) => this.edgeFrom(edge) === 'start',
        );
        const firstTask =
          firstEdges.length === 1 && !firstEdges[0]?.condition
            ? dsl.nodes.find(
                (node) => node.id === firstNodeId && node.type === 'userTask',
              )
            : undefined;
        const initialUsers =
          firstTask?.assignee?.source && firstTask.assignee.source !== 'user'
            ? []
            : (firstTask?.assignees ??
              (firstTask?.assignee?.value ? [firstTask.assignee.value] : []));
        const formVersionRow = published
          ? await tx.formVersion.findFirst({
              where: {
                formId: published.formId,
                version: published.formVersion,
              },
              select: { id: true },
            })
          : null;

        const instance = await tx.flowInstance.create({
          data: {
            flowDefId,
            flowVersion: published?.flowVersion ?? flowDef.version,
            flowVersionId: published?.id ?? null,
            formVersionId: formVersionRow?.id ?? null,
            appKey,
            flowSnapshot: dsl as never,
            formSnapshot: (formData || {}) as never,
            status: 'RUNNING',
            currentNode: firstNodeId,
            nodeBatches: initialUsers.length ? { [firstNodeId]: 1 } : {},
            clientMutationId: options.clientMutationId ?? null,
            startedBy: actor.username,
          },
        });

        if (initialUsers.length) {
          await tx.task.createMany({
            data: [...new Set(initialUsers)].map((assignee) => ({
              instanceId: instance.id,
              nodeId: firstNodeId,
              assignee,
              batch: 1,
            })),
          });
        } else {
          await this.moveToNextNode(
            tx,
            instance.id,
            'start',
            dsl,
            formData ?? {},
            {},
          );
        }
        return instance;
      },
    });
  }

  // ==========================================
  // 待办与实例详情
  // ==========================================
  async getMyTodo(assignee: string) {
    const username =
      assignee === 'all'
        ? undefined
        : (await this.accounts.requireUser(assignee)).username;
    const now = new Date();
    const ownership = username
      ? Prisma.sql`
      AND t.assignee IN (
        SELECT ${username}
        UNION ALL
        SELECT d.principalId
        FROM Delegation AS d
        WHERE d.agentId = ${username} AND d.status = 'ACTIVE'
          AND d.startAt <= ${now} AND d.endAt > ${now}
      )
      AND (
        t.assignee = ${username}
        OR EXISTS (
          SELECT 1 FROM Delegation AS d
          WHERE d.agentId = ${username} AND d.principalId = t.assignee
            AND d.status = 'ACTIVE' AND d.startAt <= ${now} AND d.endAt > ${now}
            AND d.scope IN ('ALL', CONCAT('flow:', i.flowDefId), CONCAT('node:', t.nodeId))
        )
      )`
      : Prisma.empty;
    const tasks = await this.prisma.$queryRaw<
      Array<
        Task & {
          startedBy: string | null;
          flowJson: string;
          formJson: string;
        }
      >
    >`
      SELECT t.*, i.startedBy, CAST(i.flowSnapshot AS CHAR) AS flowJson,
             CAST(i.formSnapshot AS CHAR) AS formJson
      FROM Task AS t
      INNER JOIN FlowInstance AS i ON i.id = t.instanceId AND i.status = 'RUNNING'
      WHERE t.status = 'PENDING' ${ownership}
      ORDER BY t.createdAt DESC, t.id DESC
    `;
    return tasks.map(({ flowJson, formJson, startedBy, ...task }) => {
      const snapshot = JSON.parse(flowJson) as Dsl & { name?: string };
      const formData = (JSON.parse(formJson) ?? {}) as Record<string, unknown>;
      const title =
        typeof formData.title === 'string' ? formData.title : snapshot?.name;
      return {
        ...task,
        taskId: String(task.id),
        title: title || `申请 #${task.instanceId}`,
        nodeName:
          snapshot?.nodes?.find((node) => node.id === task.nodeId)?.name ||
          task.nodeId,
        applicant: startedBy,
        formData,
        delegated: Boolean(username && task.assignee !== username),
      };
    });
  }

  async withdrawInstance(id: number, actorRef?: string) {
    if (!actorRef?.trim()) throw new ApiError('UNAUTHENTICATED');
    const actor = await this.accounts.requireUser(actorRef);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM FlowInstance WHERE id = ${id} FOR UPDATE`;
      const instance = await tx.flowInstance.findUnique({ where: { id } });
      if (!instance) throw new ApiError('RESOURCE_NOT_FOUND');
      if (instance.startedBy !== actor.username)
        throw new ApiError('FORBIDDEN', '只有发起人可以撤销申请');
      if (instance.status !== 'RUNNING')
        throw new ApiError('INSTANCE_NOT_RUNNING');
      const openTasks = await tx.task.findMany({
        where: {
          instanceId: id,
          status: { in: ['PENDING', 'PENDING_TRANSFER'] },
        },
        select: { id: true },
      });
      const taskIds = openTasks.map((task) => task.id);
      await tx.transferRequest.updateMany({
        where: { taskId: { in: taskIds }, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: new Date() },
      });
      await tx.task.updateMany({
        where: {
          id: { in: taskIds },
          status: { in: ['PENDING', 'PENDING_TRANSFER'] },
        },
        data: { status: 'CANCELLED' },
      });
      const withdrawn = await tx.flowInstance.update({
        where: { id },
        data: {
          status: 'WITHDRAWN',
          currentNode: null,
          finishedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.username,
          action: 'INSTANCE_WITHDRAWN',
          objectType: 'flowInstance',
          objectId: String(id),
        },
      });
      return withdrawn;
    });
  }

  async getMyDone(user?: string) {
    if (!user)
      throw new ApiError('VALIDATION_ERROR', '缺少 user / assignee 参数');
    const actor = await this.accounts.requireUser(user);
    const actions = ['TASK_APPROVAL', 'DELEGATED_APPROVAL'];
    return this.prisma.$transaction(async (tx) => {
      const actorLogs = await tx.auditLog.findMany({
        where: {
          actorId: actor.username,
          objectType: 'task',
          action: { in: actions },
        },
        select: { objectId: true },
      });
      const loggedIds = actorLogs
        .map((log) => Number(log.objectId))
        .filter(Number.isSafeInteger);
      const tasks = await tx.task.findMany({
        where: {
          status: { in: ['APPROVED', 'REJECTED', 'ABSTAINED'] },
          OR: [{ assignee: actor.username }, { id: { in: loggedIds } }],
        },
      });
      if (!tasks.length) return [];
      const logs = await tx.auditLog.findMany({
        where: {
          objectType: 'task',
          action: { in: actions },
          objectId: { in: tasks.map((task) => String(task.id)) },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const logByTask = new Map<string, (typeof logs)[number]>();
      for (const log of logs)
        if (!logByTask.has(log.objectId)) logByTask.set(log.objectId, log);
      const instances = await tx.flowInstance.findMany({
        where: {
          id: { in: [...new Set(tasks.map((task) => task.instanceId))] },
        },
      });
      const instanceById = new Map(
        instances.map((instance) => [instance.id, instance]),
      );
      return tasks
        .flatMap((task) => {
          const log = logByTask.get(String(task.id));
          const instance = instanceById.get(task.instanceId);
          if (!instance || (log?.actorId ?? task.assignee) !== actor.username)
            return [];
          const snapshot = instance.flowSnapshot as unknown as Dsl & {
            name?: string;
          };
          const data = instance.formSnapshot as Record<string, unknown> | null;
          const title =
            typeof data?.title === 'string' ? data.title : snapshot?.name;
          return [
            {
              taskId: String(task.id),
              instanceId: String(task.instanceId),
              title: title || `申请 #${instance.id}`,
              nodeName:
                snapshot?.nodes?.find((node) => node.id === task.nodeId)
                  ?.name || task.nodeId,
              status: task.status,
              comment: (log?.detail as { comment?: string } | null)?.comment,
              // Older self approvals did not record a separate handling timestamp.
              handledAt: (log?.createdAt ?? task.createdAt).toISOString(),
              instanceStatus: instance.status,
            },
          ];
        })
        .sort(
          (a, b) =>
            b.handledAt.localeCompare(a.handledAt) ||
            Number(b.taskId) - Number(a.taskId),
        );
    });
  }

  async getInstanceDetail(id: number) {
    const instance = await this.prisma.flowInstance.findUnique({
      where: { id },
    });
    // 公开读取：不存在统一返回 RESOURCE_NOT_FOUND（H04）
    if (!instance) throw new ApiError('RESOURCE_NOT_FOUND');
    const tasks = await this.prisma.task.findMany({
      where: { instanceId: id },
      orderBy: { id: 'asc' },
    });
    const logs = await this.prisma.auditLog.findMany({
      where: {
        OR: [
          {
            objectType: 'task',
            objectId: { in: tasks.map((task) => String(task.id)) },
          },
          { objectType: 'flowInstance', objectId: String(id) },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const taskComments = new Map<string, string>();
    for (const log of logs) {
      const comment = (log.detail as { comment?: string } | null)?.comment;
      if (log.objectType === 'task' && typeof comment === 'string')
        taskComments.set(log.objectId, comment);
    }
    const published = instance.flowVersionId
      ? await this.prisma.publishedVersion.findUnique({
          where: { id: instance.flowVersionId },
        })
      : null;
    let flowSnapshot = instance.flowSnapshot as unknown as Dsl;
    if (
      !flowSnapshot ||
      !Array.isArray(flowSnapshot.nodes) ||
      flowSnapshot.nodes.length === 0
    ) {
      const flowDef = await this.prisma.flowDefinition.findUnique({
        where: { id: instance.flowDefId },
      });
      flowSnapshot = (flowDef?.dslJson ?? {
        nodes: [],
        edges: [],
      }) as unknown as Dsl;
    }
    const fieldPermissions =
      flowSnapshot.nodes.find((node) => node.id === instance.currentNode)
        ?.fieldPermissions ?? [];
    const hidden = new Set(
      fieldPermissions
        .filter((item) => item.hidden === true)
        .map((item) => item.field),
    );
    const formSnapshot = Object.fromEntries(
      Object.entries(
        (instance.formSnapshot ?? {}) as Record<string, unknown>,
      ).filter(([field]) => !hidden.has(field)),
    );
    return {
      instance: hidden.size ? { ...instance, formSnapshot } : instance,
      tasks: tasks.map((task) =>
        taskComments.has(String(task.id))
          ? { ...task, comment: taskComments.get(String(task.id)) }
          : task,
      ),
      logs,
      flowSnapshot,
      fieldPermissions,
      ccRecords: instance.ccRecords,
      publishedVersion: published
        ? {
            id: published.id,
            version: published.version,
            formVersion: published.formVersion,
            flowVersion: published.flowVersion,
            checksum: published.checksum,
            publishedAt: published.createdAt,
          }
        : null,
    };
  }

  // ==========================================
  // 任务转交（先进入待接受，由账户模块处理接受/拒绝/超时）
  // ==========================================
  async transferTask(
    taskId: number,
    targetUser: string,
    options: TransferOptions = {},
  ) {
    return this.transfers.create(
      taskId,
      targetUser,
      options.fromUser,
      options.reason,
    );
  }

  // ==========================================
  // 审批操作：身份/代理校验 + 幂等 + 会签聚合
  // ==========================================
  async approveTask(
    taskId: number,
    action: 'APPROVED' | 'REJECTED' | 'ABSTAINED',
    options: ActOptions = {},
  ) {
    const actor = await this.accounts.requireUser(options.actorId);
    if (options.comment !== undefined && typeof options.comment !== 'string')
      throw new ApiError('VALIDATION_ERROR', '审批意见必须是字符串');
    if (
      options.formData !== undefined &&
      (!options.formData ||
        typeof options.formData !== 'object' ||
        Array.isArray(options.formData))
    )
      throw new ApiError('VALIDATION_ERROR', 'formData 必须是对象');
    return this.idempotency.run({
      key: options.clientMutationId,
      scope: 'task.act',
      body: {
        taskId,
        action,
        actorId: actor.username,
        ...(options.formData !== undefined
          ? { formData: options.formData }
          : {}),
        ...(options.comment !== undefined ? { comment: options.comment } : {}),
      },
      execute: async (tx) => {
        // Serialize votes on the same instance before reading its batch state.
        await tx.$queryRaw`SELECT id FROM FlowInstance WHERE id = (SELECT instanceId FROM Task WHERE id = ${taskId}) FOR UPDATE`;
        const task = await tx.task.findUnique({ where: { id: taskId } });
        if (!task) throw new ApiError('TASK_NOT_FOUND');

        const instance = await tx.flowInstance.findUnique({
          where: { id: task.instanceId },
        });
        if (!instance) throw new ApiError('INSTANCE_NOT_FOUND');
        if (instance.status === 'WITHDRAWN')
          throw new ApiError('TASK_ALREADY_COMPLETED');
        const closedBatches =
          (instance.closedBatches as Record<string, number[]>) || {};
        const batchClosed = (closedBatches[task.nodeId] || []).includes(
          task.batch,
        );

        // 迟到意见：批次已结束，仅记录日志，不改变结果
        if (
          (task.status === 'CANCELLED' &&
            (instance.status === 'RUNNING' || batchClosed)) ||
          (batchClosed && task.status === 'PENDING')
        ) {
          await tx.auditLog.create({
            data: {
              actorId: actor.username,
              action: 'LATE_APPROVAL',
              objectType: 'task',
              objectId: String(taskId),
              detail: { action, nodeId: task.nodeId, batch: task.batch },
            },
          });
          return {
            message:
              task.status === 'PENDING'
                ? '本批次已结束，意见仅记录为历史日志'
                : '本会签批次已结束，意见仅记录为历史日志，不触发二次流转',
          };
        }

        if (['APPROVED', 'REJECTED', 'ABSTAINED'].includes(task.status))
          throw new ApiError('TASK_ALREADY_COMPLETED');
        if (instance.status !== 'RUNNING')
          throw new ApiError('INSTANCE_NOT_RUNNING');

        // 转交中的任务不能直接审批（H07）；其余非待办状态视为已结束（H06）
        if (task.status === 'PENDING_TRANSFER')
          throw new ApiError(
            'TASK_STATE_CONFLICT',
            '任务正在转交中，不能直接审批，请等待转交结果',
          );
        if (task.status !== 'PENDING')
          throw new ApiError('TASK_ALREADY_COMPLETED');

        // 审批人校验：本人或有效代理人；代理存在但已过期/撤销 → PROXY_GRANT_EXPIRED（H11）
        let actedBy = task.assignee;
        if (actor.username !== task.assignee) {
          const scope = [
            task.assignee,
            actor.username,
            instance.flowDefId,
            task.nodeId,
          ] as const;
          if (!(await this.delegations.findActiveDelegate(...scope))) {
            if (await this.delegations.findDelegateRecord(...scope))
              throw new ApiError('PROXY_GRANT_EXPIRED');
            throw new ApiError('TASK_NOT_ASSIGNEE');
          }
          actedBy = actor.username;
        }

        const snapshot = instance.flowSnapshot as unknown as Dsl;
        const existingData = (instance.formSnapshot ?? {}) as Record<
          string,
          unknown
        >;
        const formData = { ...existingData };
        const permissions =
          snapshot?.nodes?.find((node) => node.id === task.nodeId)
            ?.fieldPermissions ?? [];
        for (const [field, value] of Object.entries(options.formData ?? {})) {
          if (JSON.stringify(value) === JSON.stringify(existingData[field]))
            continue;
          const permission = permissions.find((item) => item.field === field);
          if (
            permission?.readonly !== false ||
            permission.hidden ||
            ['__proto__', 'constructor', 'prototype'].includes(field)
          ) {
            throw new ApiError('FORBIDDEN', '字段不可编辑', [
              { field, reason: '字段在当前节点只读、隐藏或未授权编辑' },
            ]);
          }
          formData[field] = value;
        }
        const updated = await tx.task.updateMany({
          where: { id: taskId, status: 'PENDING' },
          data: { status: action },
        });
        // 并发竞态：读取后被他人处理 → 视为已结束（H06）
        if (updated.count === 0) throw new ApiError('TASK_ALREADY_COMPLETED');
        if (options.formData !== undefined) {
          await tx.flowInstance.update({
            where: { id: instance.id },
            data: { formSnapshot: formData as never },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: actedBy,
            action:
              actedBy === task.assignee
                ? 'TASK_APPROVAL'
                : 'DELEGATED_APPROVAL',
            objectType: 'task',
            objectId: String(taskId),
            detail: {
              principal: task.assignee,
              action,
              nodeId: task.nodeId,
              ...(options.comment !== undefined
                ? { comment: options.comment }
                : {}),
            },
          },
        });

        const batchTasks = await tx.task.findMany({
          where: {
            instanceId: task.instanceId,
            nodeId: task.nodeId,
            batch: task.batch,
          },
        });
        const node = snapshot?.nodes?.find((item) => item.id === task.nodeId);
        const pending = batchTasks.filter((item) =>
          ['PENDING', 'PENDING_TRANSFER'].includes(item.status),
        ).length;
        const explicitReject =
          action === 'REJECTED' &&
          (node?.reject?.enabled ||
            !node?.countersign?.policy?.mode ||
            node.countersign.policy.mode === 'all');
        const possible = this.isBatchPassed(batchTasks, node, pending);
        if (!explicitReject && !batchClosed && pending && possible) {
          return { message: '当前人员已提交，等待其他会签人员' };
        }
        if (batchClosed)
          return { message: '本批次已结束，意见仅记录为历史日志' };
        const passed =
          !explicitReject && !pending && this.isBatchPassed(batchTasks, node);
        if (!passed || pending) {
          await tx.task.updateMany({
            where: {
              instanceId: task.instanceId,
              nodeId: task.nodeId,
              batch: task.batch,
              status: { in: ['PENDING', 'PENDING_TRANSFER'] },
            },
            data: { status: 'CANCELLED' },
          });
        }
        closedBatches[task.nodeId] = [
          ...(closedBatches[task.nodeId] || []),
          task.batch,
        ];
        if (!passed) {
          const config = node?.reject;
          let target: DslNode | undefined;
          if (
            config?.enabled &&
            config.target === 'initiator' &&
            instance.startedBy
          ) {
            target = {
              id: 'start',
              type: 'start',
              assignees: [instance.startedBy],
            };
          } else if (config?.enabled && config.target === 'node') {
            target = snapshot?.nodes?.find(
              (item) => item.id === config.nodeId && item.type === 'userTask',
            );
          } else if (config?.enabled && config.target === 'previous') {
            const firstTaskId = Math.min(
              task.id,
              ...batchTasks.map((item) => item.id),
            );
            const previous = await tx.task.findFirst({
              where: {
                instanceId: instance.id,
                id: { lt: firstTaskId },
                nodeId: { notIn: [task.nodeId, 'start'] },
              },
              orderBy: { id: 'desc' },
            });
            target = snapshot?.nodes?.find(
              (item) =>
                item.id === previous?.nodeId && item.type === 'userTask',
            );
          }
          if (!target || target.id === task.nodeId) {
            return tx.flowInstance.update({
              where: { id: instance.id },
              data: {
                status: 'REJECTED',
                closedBatches: closedBatches as never,
                finishedAt: new Date(),
              },
            });
          }
          return this.openApprovalNode(
            tx,
            instance.id,
            target,
            (instance.nodeBatches ?? {}) as Record<string, number>,
            closedBatches,
          );
        }
        let dsl = instance.flowSnapshot as unknown as Dsl;
        if (!dsl || !Array.isArray(dsl.nodes) || dsl.nodes.length === 0) {
          const flowDef = await tx.flowDefinition.findUnique({
            where: { id: instance.flowDefId },
          });
          dsl = (flowDef?.dslJson ?? {
            nodes: [],
            edges: [],
          }) as unknown as Dsl;
        }
        return this.moveToNextNode(
          tx,
          task.instanceId,
          task.nodeId,
          dsl,
          formData,
          (instance.nodeBatches ?? {}) as Record<string, number>,
          closedBatches,
        );
      },
    });
  }

  // ==========================================
  // 辅助
  // ==========================================
  private isBatchPassed(
    tasks: Array<{ status: string }>,
    node?: DslNode,
    remaining = 0,
  ): boolean {
    const total = tasks.length;
    const approved =
      tasks.filter((t) => t.status === 'APPROVED').length + remaining;
    const mode = node?.countersign?.policy?.mode || 'all';
    if (mode === 'any') return approved >= 1;
    if (mode === 'ratio' || mode === 'percentage') {
      const percent = Number(
        node?.countersign?.policy?.threshold ??
          node?.countersign?.policy?.percent ??
          100,
      );
      return total > 0 && approved * 100 >= percent * total;
    }
    return total > 0 && approved === total;
  }

  private assertRequiredFields(
    formDsl: unknown,
    formData: Record<string, unknown>,
  ) {
    const dsl = formDsl as { fields?: unknown[] } | null;
    if (!dsl || !Array.isArray(dsl.fields)) return;
    const missing: string[] = [];
    const walk = (fields: unknown[]) => {
      fields.forEach((raw) => {
        if (!raw || typeof raw !== 'object') return;
        const field = raw as {
          name?: string;
          label?: string;
          required?: boolean;
          children?: unknown[];
        };
        if (field.required) {
          const key = field.name || '';
          const value = key ? formData[key] : undefined;
          if (value === undefined || value === null || value === '')
            missing.push(field.label || key || '(未命名字段)');
        }
        if (Array.isArray(field.children)) walk(field.children);
      });
    };
    walk(dsl.fields);
    if (missing.length > 0) {
      throw new ApiError(
        'VALIDATION_ERROR',
        '必填字段未通过，申请未创建',
        missing.map((m) => ({ field: m, reason: '必填字段为空' })),
      );
    }
  }

  private edgeFrom(edge: DslEdge): string | undefined {
    return typeof edge.from === 'string'
      ? edge.from
      : typeof edge.source === 'string'
        ? edge.source
        : undefined;
  }

  private edgeTo(edge: DslEdge): string | undefined {
    return typeof edge.to === 'string'
      ? edge.to
      : typeof edge.target === 'string'
        ? edge.target
        : undefined;
  }
}
