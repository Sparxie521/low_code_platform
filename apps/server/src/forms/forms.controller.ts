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

import { IdPipe } from '../common/id.pipe';
import { FormsService } from './forms.service';

@Controller('api/forms')
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  @Post()
  create(
    @Headers('x-user-id') actor: string | undefined,
    @Body()
    body: {
      name: string;
      dslJson: Record<string, unknown>;
      clientMutationId?: string;
    },
  ) {
    return this.formsService.create(actor, body);
  }

  @Get()
  findAll() {
    return this.formsService.findAll();
  }

  @Post('draft')
  saveDraft(
    @Headers('x-user-id') actor: string | undefined,
    @Body()
    body: {
      fields: unknown[];
      timestamp: number;
      formId?: number;
      clientMutationId?: string;
      lockToken?: string;
      baseRevision?: number;
    },
  ) {
    return this.formsService.saveDraft(actor, body);
  }

  @Get(':id')
  findOne(@Param('id', IdPipe) id: number) {
    return this.formsService.findOne(id);
  }

  @Put(':id')
  update(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body()
    body: {
      name?: string;
      dslJson?: Record<string, unknown>;
      lockToken?: string;
      baseRevision?: number;
      clientMutationId?: string;
    },
  ) {
    return this.formsService.update(actor, id, body);
  }

  @Delete(':id')
  remove(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.formsService.remove(actor, id);
  }

  @Post(':id/lock')
  lock(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { userId?: string; sessionId?: string } | undefined,
  ) {
    return this.formsService.lockForm(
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
    return this.formsService.renewLock(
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
    return this.formsService.unlock(actor || body?.userId, id, body?.token);
  }
}
