import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { FlowsService } from './flows.service';
import { ApiBody } from '@nestjs/swagger';

@Controller('api/flows')
export class FlowsController {
  constructor(private readonly flowsService: FlowsService) {}

  @Post()
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: '设备借用流程' },
        formRef: { type: 'number', example: 1 },
        dslJson: { 
          type: 'object', 
          example: { nodes: [], edges: [] } 
        },
      },
    },
  })
  create(@Body() body: { name: string; formRef: number; dslJson: any }) {
    return this.flowsService.create(body);
  }

  @Get()
  findAll() {
    return this.flowsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.flowsService.findOne(+id);
  }

  @Put(':id')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: '更新流程名字' },
        formRef: { type: 'number', example: 1 },
        dslJson: { type: 'object', example: { nodes: [], edges: [] } },
      },
    },
  })
  update(@Param('id') id: string, @Body() body: { name?: string; formRef?: number; dslJson?: any }) {
    return this.flowsService.update(+id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.flowsService.remove(+id);
  }
}