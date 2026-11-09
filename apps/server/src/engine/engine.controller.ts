import { Controller, Get, Post, Body, Param, Query } from '@nestjs/common';
import { EngineService } from './engine.service';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service'; // 引入 Prisma

@Controller('api')
export class EngineController {
  // 在 constructor 里注入 PrismaService
  constructor(
    private readonly engineService: EngineService,
    private readonly prisma: PrismaService,
  ) {}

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

  // 把清理接口放进类里面！
  @Get('clear-tasks')
  async clearTasks() {
    const res = await this.prisma.task.deleteMany({});
    return { message: '成功清空所有待办', count: res.count };
  }
}
