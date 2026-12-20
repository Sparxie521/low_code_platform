import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { ApiError } from '../common/api-error';
import { WorkflowService } from './workflow.service';
import type { CreateInstanceDto } from './workflow.service';
import type { FlowDSL } from './flow-types';
import type { TaskAction } from './engine';

const TASK_ACTIONS: TaskAction[] = ['approve', 'reject', 'abstain'];

/** 幂等键：请求头 client-mutation-id / x-client-mutation-id，或请求体里的 requestId 等字段 */
function requestKey(
  headers: Record<string, string | string[] | undefined>,
  body: unknown,
): string | undefined {
  const header = headers['client-mutation-id'] ?? headers['x-client-mutation-id'];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (fromHeader && fromHeader.trim()) return fromHeader.trim();
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    for (const name of ['requestId', 'clientMutationId', 'idempotencyKey']) {
      if (typeof record[name] === 'string' && record[name].trim()) return record[name].trim();
    }
  }
  return undefined;
}

/** 表单存储（内存，后端重启会清） */
interface FormRecord {
  id: number;
  name: string;
  dslJson: { fields: unknown[] };
  revision: number;
  updatedAt: string;
  createdAt: string;
  lockHolder?: string;
}

const FORMS = new Map<number, FormRecord>();
let NEXT_FORM_ID = 1;

@Controller()
export class WorkflowController {
  constructor(private readonly workflow: WorkflowService) {}

  @Get('published-apps')
  listPublications() {
    return this.workflow.listPublications();
  }

  @Post('published-apps')
  publish(@Body() body: unknown, @Headers() headers: Record<string, string | undefined>) {
    return this.workflow.publish(body, requestKey(headers, body));
  }

  @Post('flow-definitions')
  saveFlow(@Body() body: FlowDSL, @Headers() headers: Record<string, string | undefined>) {
    if (!body?.id || !Array.isArray(body?.nodes)) {
      throw new ApiError('INVALID_DSL', 'FlowDSL 缺少 id 或 nodes', [
        { field: 'id', reason: 'id 必填' },
        { field: 'nodes', reason: 'nodes 必须是数组' },
      ]);
    }
    return this.workflow.saveFlow(body, requestKey(headers, body));
  }

  @Get('flow-definitions/:id')
  getFlowDef(@Param('id') id: string) {
    const flow = this.workflow.getFlowById(id);
    if (!flow) throw new ApiError('FLOW_NOT_FOUND', `流程 ${id} 不存在`);
    return flow;
  }

  @Get('flow')
  getFlow() {
    return this.workflow.getFlow();
  }

  @Get('users')
  getUsers() {
    return this.workflow.getUsers();
  }

  @Get('instances')
  list() {
    return this.workflow.list();
  }

  @Post('instances')
  create(@Body() body: CreateInstanceDto, @Headers() headers: Record<string, string | undefined>) {
    if (body.formData && typeof body.formData !== 'object') {
      throw new ApiError('VALIDATION_FAILED', 'formData 必须是对象', [
        { field: 'formData', reason: '期望 object' },
      ]);
    }
    return this.workflow.create(body, requestKey(headers, body));
  }

  /** 单步调试使用独立内存数据，不参与正式实例、待办和归档记录。 */
  @Post('debug/instances')
  createDebug(@Body() body: CreateInstanceDto) {
    return this.workflow.createDebug(body);
  }

  @Get('debug/instances')
  listDebug() {
    return this.workflow.listDebug();
  }

  /** 设计文档写的是 /api/instance/:id，这里两个路径都保留 */
  @Get('instance/:id')
  getInstanceAlias(@Param('id') id: string) {
    return this.get(id);
  }

  @Get('instances/:id')
  get(@Param('id') id: string) {
    try {
      return this.workflow.detail(id);
    } catch {
      throw new ApiError('INSTANCE_NOT_FOUND', `实例 ${id} 不存在`);
    }
  }

  @Get('my-todo')
  myTodo(@Query('user') user?: string, @Query('assignee') assignee?: string) {
    // 兼容两种参数名：?user= 与后端分支约定的 ?assignee=
    const who = user ?? assignee;
    if (!who) {
      throw new ApiError(
        'VALIDATION_FAILED',
        '缺少 user / assignee 参数，例：/api/my-todo?user=zhang',
        [{ field: 'user', reason: '必填' }],
      );
    }
    return this.workflow.myTodo(who);
  }

  /** 已办：本人处理过的任务（同意 / 驳回 / 弃权） */
  @Get('my-done')
  myDone(@Query('user') user?: string, @Query('assignee') assignee?: string) {
    const who = user ?? assignee;
    if (!who) {
      throw new ApiError(
        'VALIDATION_FAILED',
        '缺少 user / assignee 参数，例：/api/my-done?user=zhang',
        [{ field: 'user', reason: '必填' }],
      );
    }
    return this.workflow.myDone(who);
  }

  /** 转交：把待办改派给其他人（复用原任务，留 transfer 日志） */
  @Post('tasks/:id/transfer')
  transfer(
    @Param('id') id: string,
    @Body() body: { actor?: string; toUser?: string; comment?: string },
  ) {
    if (!body.actor) {
      throw new ApiError('VALIDATION_FAILED', '缺少 actor', [{ field: 'actor', reason: '必填' }]);
    }
    if (!body.toUser) {
      throw new ApiError('VALIDATION_FAILED', '缺少 toUser', [{ field: 'toUser', reason: '必填' }]);
    }
    return this.workflow.transfer(id, body.actor, body.toUser, body.comment);
  }

  @Post('tasks/:id/act')
  act(
    @Param('id') id: string,
    @Body()
    body: {
      actor?: string;
      action?: TaskAction;
      comment?: string;
      formData?: Record<string, unknown>;
    },
  ) {
    if (!body.actor) {
      throw new ApiError('VALIDATION_FAILED', '缺少 actor', [{ field: 'actor', reason: '必填' }]);
    }
    if (!body.action || !TASK_ACTIONS.includes(body.action)) {
      throw new ApiError('VALIDATION_FAILED', 'action 只能是 approve / reject / abstain', [
        { field: 'action', reason: '只接受 approve、reject、abstain' },
      ]);
    }
    if (
      body.formData !== undefined &&
      (typeof body.formData !== 'object' || body.formData === null)
    ) {
      throw new ApiError('VALIDATION_FAILED', 'formData 必须是对象', [
        { field: 'formData', reason: '期望 object' },
      ]);
    }
    // 引擎内部抛的都是带错误码的 ApiError，交给全局过滤器统一输出
    return this.workflow.act(id, body.actor, body.action, body.comment, body.formData);
  }

  @Post('debug/tasks/:id/act')
  actDebug(
    @Param('id') id: string,
    @Body()
    body: {
      actor?: string;
      action?: TaskAction;
      comment?: string;
    },
  ) {
    if (!body.actor) throw new ApiError('VALIDATION_FAILED', '缺少 actor');
    if (!body.action || !TASK_ACTIONS.includes(body.action)) {
      throw new ApiError('VALIDATION_FAILED', 'action 只能是 approve / reject / abstain');
    }
    return this.workflow.actDebug(id, body.actor, body.action, body.comment);
  }
  @Post('forms')
  saveForm(
    @Body()
    body: {
      name?: string;
      dslJson?: { fields: unknown[] };
      formId?: number;
      revision?: number;
      clientMutationId?: string;
    },
  ) {
    const fields = body?.dslJson?.fields;
    if (!Array.isArray(fields)) {
      throw new BadRequestException('dslJson.fields 必须是数组');
    }
    const now = new Date().toISOString();

    // 覆盖保存（带 formId）
    if (body.formId !== undefined) {
      const existing = FORMS.get(body.formId);
      if (!existing) throw new NotFoundException(`表单 ${body.formId} 不存在`);
      // 简单乐观锁：前端传了 revision 就检查
      if (body.revision !== undefined && existing.revision !== body.revision) {
        throw new ConflictException('本地版本已过期，请回读表单');
      }
      existing.name = body.name ?? existing.name;
      existing.dslJson = { fields };
      existing.revision += 1;
      existing.updatedAt = now;
      return { id: existing.id, revision: existing.revision };
    }

    // 新建
    const id = NEXT_FORM_ID++;
    const record: FormRecord = {
      id,
      name: body.name ?? '未命名表单',
      dslJson: { fields },
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    FORMS.set(id, record);
    return { id, revision: record.revision };
  }

  /** GET /forms — 列出所有表单（回读用） */
  @Get('forms')
  listForms() {
    return [...FORMS.values()].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }

  /** POST /forms/draft — 自动保存草稿 */
  @Post('forms/draft')
  saveDraft(
    @Body()
    body: {
      formId: number;
      fields: unknown[];
      revision?: number;
      clientMutationId?: string;
      timestamp?: number;
    },
  ) {
    const id = body?.formId;
    if (typeof id !== 'number') {
      throw new BadRequestException('formId 必须是数字');
    }
    if (!Array.isArray(body.fields)) {
      throw new BadRequestException('fields 必须是数组');
    }
    const existing = FORMS.get(id);
    if (!existing) throw new NotFoundException(`表单 ${id} 不存在`);

    if (body.revision !== undefined && existing.revision !== body.revision) {
      throw new ConflictException('本地版本已过期，请回读表单');
    }
    existing.dslJson = { fields: body.fields };
    existing.revision += 1;
    existing.updatedAt = new Date().toISOString();
    return { revision: existing.revision };
  }

  /** POST /forms/:id/lock — 编辑锁 */
  @Post('forms/:id/lock')
  lockForm(@Param('id') id: string, @Body() body: { holder?: string }) {
    const numId = Number(id);
    const existing = FORMS.get(numId);
    if (!existing) throw new NotFoundException(`表单 ${id} 不存在`);
    if (existing.lockHolder && existing.lockHolder !== (body.holder ?? 'anonymous')) {
      throw new ConflictException(`表单正被 ${existing.lockHolder} 编辑`);
    }
    existing.lockHolder = body.holder ?? 'anonymous';
    return { locked: true, holder: existing.lockHolder };
  }

  /** DELETE /forms/:id/lock — 释放锁 */
  @Post('forms/:id/unlock')
  unlockForm(@Param('id') id: string) {
    const numId = Number(id);
    const existing = FORMS.get(numId);
    if (!existing) throw new NotFoundException(`表单 ${id} 不存在`);
    existing.lockHolder = undefined;
    return { locked: false };
  }
}
