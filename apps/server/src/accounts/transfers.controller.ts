import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { IdPipe } from '../common/id.pipe';
import {
  DelegationsService,
  type DelegationInput,
} from './delegations.service';
import { TransfersService } from './transfers.service';

@Controller('api')
export class TransfersController {
  constructor(
    private readonly transfers: TransfersService,
    private readonly delegations: DelegationsService,
  ) {}

  @Get('transfers')
  inbox(
    @Headers('x-user-id') headerUserId?: string,
    @Query('userId') queryUserId?: string,
  ) {
    return this.transfers.inbox(headerUserId || queryUserId);
  }

  @Post('transfers/:id/accept')
  accept(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { userId?: string },
  ) {
    return this.transfers.accept(actor || body.userId, id);
  }

  @Post('transfers/:id/reject')
  reject(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
    @Body() body: { userId?: string },
  ) {
    return this.transfers.reject(actor || body.userId, id);
  }

  @Get('delegations')
  listDelegations(
    @Query('principalId') principalId?: string,
    @Query('agentId') agentId?: string,
  ) {
    return this.delegations.list({ principalId, agentId });
  }

  @Post('delegations')
  createDelegation(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: DelegationInput,
  ) {
    return this.delegations.create(actor, body);
  }

  @Post('delegations/:id/revoke')
  revokeDelegation(
    @Headers('x-user-id') actor: string | undefined,
    @Param('id', IdPipe) id: number,
  ) {
    return this.delegations.revoke(actor, id);
  }
}
