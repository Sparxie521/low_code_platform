import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Headers,
} from '@nestjs/common';
import { EngineService } from './engine.service';
import { ApiBody, ApiQuery, ApiParam } from '@nestjs/swagger';
import { IdPipe } from '../common/id.pipe';
import { ApiError } from '../common/api-error';

@Controller('api')
export class EngineController {
  constructor(private readonly engineService: EngineService) {}

  // 单数为主，复数作为兼容别名（前端历史上两种都写过）
  @Post(['instance', 'instances'])
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        flowDefId: { type: 'number', example: 1 },
        formData: {
          type: 'object',
          example: { days: 10, value: 60000, reason: '项目开发需要' },
        },
        clientMutationId: { type: 'string', example: 'apply-20261207-001' },
      },
    },
  })
  start(
    @Headers('x-user-id') headerActor: string | undefined,
    @Body()
    body: {
      flowDefId: number;
      formData: Record<string, unknown>;
      actorId?: string;
      appKey?: string;
      clientMutationId?: string;
    },
  ) {
    return this.engineService.startProcess(body.flowDefId, body.formData, {
      clientMutationId: body.clientMutationId,
      actorId: headerActor || body.actorId,
      appKey: body.appKey,
    });
  }

  @Get(['instance/:id', 'instances/:id'])
  getDetail(@Param('id', IdPipe) id: number) {
    return this.engineService.getInstanceDetail(id);
  }

  @Post(['instance/:id/withdraw', 'instances/:id/withdraw'])
  withdraw(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.engineService.withdrawInstance(id, actor);
  }

  @Get('my-todo')
  @ApiQuery({
    name: 'assignee',
    required: false,
    description: '用户ID，不传查全量',
  })
  getTodo(
    @Headers('x-session-user') sessionUser: string | undefined,
    @Query('assignee') assignee?: string,
    @Query('user') user?: string,
  ) {
    return this.engineService.getMyTodo(
      sessionUser || assignee?.trim() || user?.trim() || 'all',
    );
  }

  @Get('my-done')
  getDone(
    @Headers('x-session-user') sessionUser: string | undefined,
    @Query('assignee') assignee?: string,
    @Query('user') user?: string,
  ) {
    return this.engineService.getMyDone(
      sessionUser || assignee?.trim() || user?.trim(),
    );
  }

  @Post(['task/:id/act', 'tasks/:id/act'])
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', example: 'APPROVED' },
        actorId: { type: 'string', example: 'u-1001' },
        clientMutationId: { type: 'string', example: 'approve-t45-001' },
      },
    },
  })
  async act(
    @Headers('x-user-id') headerActor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body()
    body: {
      action?: string;
      actorId?: string;
      actor?: string;
      formData?: Record<string, unknown>;
      comment?: string;
      clientMutationId?: string;
    },
  ) {
    const actions = {
      approve: 'APPROVED',
      approved: 'APPROVED',
      reject: 'REJECTED',
      rejected: 'REJECTED',
      abstain: 'ABSTAINED',
      abstained: 'ABSTAINED',
    } as const;
    const key =
      typeof body?.action === 'string' ? body.action.toLowerCase() : '';
    if (!Object.prototype.hasOwnProperty.call(actions, key)) {
      throw new ApiError('VALIDATION_ERROR', '审批操作不合法', [
        { field: 'action', reason: '只支持同意、驳回或弃权' },
      ]);
    }
    const result = await this.engineService.approveTask(
      id,
      actions[key as keyof typeof actions],
      {
        actorId: headerActor || body.actorId || body.actor,
        clientMutationId: body.clientMutationId,
        ...(body.formData !== undefined ? { formData: body.formData } : {}),
        ...(body.comment !== undefined ? { comment: body.comment } : {}),
      },
    );
    return { ...result, taskId: id, result };
  }

  @Post(['task/:id/transfer', 'tasks/:id/transfer'])
  @ApiParam({ name: 'id', description: '要转交的任务 ID', example: 1 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        targetUser: { type: 'string', example: 'u-2001' },
        fromUser: { type: 'string', example: 'u-1001' },
        reason: { type: 'string', example: '请假外出' },
      },
    },
  })
  transfer(
    @Headers('x-user-id') headerActor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body()
    body: {
      targetUser?: string;
      toUser?: string;
      fromUser?: string;
      actor?: string;
      reason?: string;
      comment?: string;
    },
  ) {
    const target = body?.targetUser || body?.toUser;
    if (!target) throw new ApiError('VALIDATION_ERROR', '缺少转交接收人');
    return this.engineService.transferTask(id, target, {
      fromUser: headerActor || body.fromUser || body.actor,
      reason: body.reason ?? body.comment,
    });
  }
}
