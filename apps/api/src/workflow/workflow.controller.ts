import {
  BadRequestException,
  Body,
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
}
