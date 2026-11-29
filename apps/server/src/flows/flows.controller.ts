import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
} from '@nestjs/common';
import { FlowsService } from './flows.service';
import { ApiBody } from '@nestjs/swagger';

interface FlowBody {
  name?: string;
  formRef?: number;
  dslJson?: Record<string, unknown>;
}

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
        dslJson: { type: 'object', example: { nodes: [], edges: [] } },
      },
    },
  })
  create(@Body() body: FlowBody) {
    const pureBody = JSON.parse(JSON.stringify(body));
    return this.flowsService.create(pureBody);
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
        name: { type: 'string', example: '更新后的名字' },
        formRef: { type: 'number', example: 1 },
        dslJson: { type: 'object', example: { nodes: [], edges: [] } },
      },
    },
  })
  update(@Param('id') id: string, @Body() body: FlowBody) {
    const pureBody = JSON.parse(JSON.stringify(body));
    return this.flowsService.update(+id, pureBody);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.flowsService.remove(+id);
  }
}
