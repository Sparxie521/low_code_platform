import { Controller, Post, Body } from '@nestjs/common';
import { EngineService } from './engine.service';
import { ApiBody } from '@nestjs/swagger';

@Controller('api/engine')
export class EngineController {
  constructor(private readonly engineService: EngineService) {}

  @Post('start')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        flowDefId: { type: 'number', example: 1 },
        formData: { type: 'object', example: { value: 60000 } },
      },
    },
  })
  start(@Body() body: { flowDefId: number; formData: any }) {
    return this.engineService.startProcess(body.flowDefId, body.formData);
  }

  @Post('approve')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        taskId: { type: 'number', example: 1 },
        action: { type: 'string', example: 'APPROVED' },
      },
    },
  })
  approve(@Body() body: { taskId: number; action: 'APPROVED' | 'REJECTED' }) {
    return this.engineService.approveTask(body.taskId, body.action);
  }
}
