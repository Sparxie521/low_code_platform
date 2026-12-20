import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';

import { IdPipe } from '../common/id.pipe';
import { type ApplicationDraftInput, FlowsService } from './flows.service';

interface FlowBody {
  name?: string;
  formRef?: number;
  dslJson?: Record<string, unknown>;
  clientMutationId?: string;
  lockToken?: string;
  baseRevision?: number;
  // 兼容设计器直接提交整份 FlowDSL
  id?: unknown;
  version?: unknown;
  nodes?: unknown;
  edges?: unknown;
}

const flowBodySchema = {
  schema: {
    type: 'object',
    properties: {
      name: { type: 'string', example: '设备借用流程' },
      formRef: { type: 'number', example: 1 },
      dslJson: { type: 'object', example: { nodes: [], edges: [] } },
      clientMutationId: { type: 'string', example: 'flow-save-001' },
      lockToken: { type: 'string', example: '锁标识' },
      baseRevision: { type: 'number', example: 1 },
    },
  },
};

@Controller(['api/flows', 'api/flow-definitions'])
export class FlowsController {
  constructor(private readonly flowsService: FlowsService) {}

  @Post('application-draft')
  createApplication(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: ApplicationDraftInput,
  ) {
    return this.flowsService.createApplication(actor, body);
  }

  @Post()
  @ApiBody(flowBodySchema)
  create(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: FlowBody,
  ) {
    return this.flowsService.create(actor, JSON.parse(JSON.stringify(body)));
  }

  @Get()
  findAll() {
    return this.flowsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', IdPipe) id: number) {
    return this.flowsService.findOne(id);
  }

  @Put(':id')
  @ApiBody(flowBodySchema)
  update(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: FlowBody,
  ) {
    return this.flowsService.update(
      actor,
      id,
      JSON.parse(JSON.stringify(body)),
    );
  }

  @Delete(':id')
  remove(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.flowsService.remove(actor, id);
  }

  @Post(':id/lock')
  lock(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { userId?: string; sessionId?: string } | undefined,
  ) {
    return this.flowsService.lockFlow(
      actor || body?.userId,
      id,
      body?.sessionId,
    );
  }

  @Put(':id/lock')
  renew(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body()
    body: { userId?: string; token?: string; sessionId?: string } | undefined,
  ) {
    return this.flowsService.renewLock(
      actor || body?.userId,
      id,
      body?.token || '',
      body?.sessionId,
    );
  }

  @Delete(':id/lock')
  unlock(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { userId?: string; token?: string } | undefined,
  ) {
    return this.flowsService.unlock(actor || body?.userId, id, body?.token);
  }
}
