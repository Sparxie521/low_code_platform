import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { WorkflowService } from './workflow.service';
import type { CreateInstanceDto } from './workflow.service';
import { isRecord } from './publication';
import type { FlowDSL } from './flow-types';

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

  @Post('flow-definitions')
  saveFlow(@Body() body: FlowDSL) {
    if (!body?.id || !Array.isArray(body?.nodes)) {
      throw new BadRequestException('FlowDSL 缺少 id 或 nodes');
    }
    return this.workflow.saveFlow(body);
  }

  @Get('flow-definitions/:id')
  getFlowDef(@Param('id') id: string) {
    const flow = this.workflow.getFlowById(id);
    if (!flow) throw new NotFoundException(`流程 ${id} 不存在`);
    return flow;
  }

  @Get('flow')
  getFlow() {
    return this.workflow.getFlow();
  }

  @Get('published-apps')
  listPublications() {
    return this.workflow.listPublications();
  }

  @Post('published-apps')
  publish(@Body() body: unknown) {
    return this.workflow.publish(body);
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
  create(@Body() body: CreateInstanceDto) {
    if (!isRecord(body) || (body.formData !== undefined && !isRecord(body.formData))) {
      throw new BadRequestException('formData 必须是对象');
    }
    if (
      [body.flowId, body.title, body.applicant].some(
        (value) => value !== undefined && typeof value !== 'string',
      )
    ) {
      throw new BadRequestException('flowId、title 和 applicant 必须是文本');
    }
    return this.workflow.create(body);
  }

  @Get('instances/:id')
  get(@Param('id') id: string) {
    try {
      return this.workflow.get(id);
    } catch {
      throw new NotFoundException(`实例 ${id} 不存在`);
    }
  }

  @Get('my-todo')
  myTodo(@Query('user') user?: string) {
    if (!user) throw new BadRequestException('缺少 user 参数，例：/api/my-todo?user=zhang');
    return this.workflow.myTodo(user);
  }

  @Post('tasks/:id/act')
  act(
    @Param('id') id: string,
    @Body() body: { actor?: string; action?: 'approve' | 'reject'; comment?: string },
  ) {
    if (!body.actor) throw new BadRequestException('缺少 actor');
    if (body.action !== 'approve' && body.action !== 'reject') {
      throw new BadRequestException('action 只能是 approve 或 reject');
    }
    try {
      return this.workflow.act(id, body.actor, body.action, body.comment);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  // ====================== 表单接口 ======================

  /** POST /forms — 新建或覆盖保存 */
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
  lockForm(
    @Param('id') id: string,
    @Body() body: { holder?: string },
  ) {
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
