import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { EngineService } from './engine.service';

@Controller('api')
export class EngineController {
  constructor(private readonly engineService: EngineService) {}

  @Post('instance')
  start(@Body() body: { flowDefId: number; formData: any }) {
    return this.engineService.startProcess(body.flowDefId, body.formData);
  }

  @Get('my-todo')
  getTodo() {
    return this.engineService.getMyTodo('all');
  }

  @Get('instance/:id')
  getDetail(@Param('id') id: string) {
    return this.engineService.getInstanceDetail(+id);
  }

  @Post('task/:id/act')
  act(@Param('id') id: string, @Body() body: { action: 'APPROVED' | 'REJECTED' }) {
    return this.engineService.approveTask(+id, body.action);
  }
}
