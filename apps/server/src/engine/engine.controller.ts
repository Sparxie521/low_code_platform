import { Controller, Get, Post, Body, Param, Query } from '@nestjs/common';
import { EngineService } from './engine.service';
import { ApiBody, ApiQuery, ApiParam } from '@nestjs/swagger';

@Controller('api')
export class EngineController {
  constructor(private readonly engineService: EngineService) {}

  @Post('instance')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        flowDefId: { type: 'number', example: 1 },
        formData: {
          type: 'object',
          example: { days: 10, value: 60000, reason: '项目开发需要' },
        },
      },
    },
  })
  start(
    @Body() body: { flowDefId: number; formData: Record<string, unknown> },
  ) {
    return this.engineService.startProcess(body.flowDefId, body.formData);
  }

  @Get('my-todo')
  @ApiQuery({
    name: 'assignee',
    required: false,
    description: '用户ID，不传查全量',
  })
  getTodo(@Query('assignee') assignee?: string) {
    return this.engineService.getMyTodo(assignee || 'all');
  }

  @Get('instance/:id')
  getDetail(@Param('id') id: string) {
    return this.engineService.getInstanceDetail(+id);
  }

  @Post('task/:id/act')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', example: 'APPROVED' },
      },
    },
  })
  act(
    @Param('id') id: string,
    @Body() body: { action: 'APPROVED' | 'REJECTED' },
  ) {
    return this.engineService.approveTask(+id, body.action);
  }

  @Post('task/:id/transfer')
  @ApiParam({ name: 'id', description: '要转交的任务 ID', example: 1 }) //告诉 Swagger 这里有必填的 id
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        targetUser: { type: 'string', example: 'u-2001' },
      },
    },
  })
  transfer(@Param('id') id: string, @Body() body: { targetUser: string }) {
    return this.engineService.transferTask(+id, body.targetUser);
  }
}
