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
import { LocksService } from './locks.service';

interface AcquireBody {
  userId?: string;
  sessionId?: string;
}

interface ReleaseBody extends AcquireBody {
  token?: string;
}

interface ForceUnlockBody {
  actorId?: string;
  reason?: string;
}

@Controller('api/locks')
export class LocksController {
  constructor(private readonly locksService: LocksService) {}

  @Post(':objectType/:objectId')
  acquire(
    @Headers('x-user-id') headerUserId: string | undefined,
    @Param('objectType') objectType: string,
    @Param('objectId', IdPipe) objectId: number,
    @Body() body: AcquireBody | undefined,
  ) {
    return this.locksService.acquire(
      LocksService.normalizeType(objectType),
      objectId,
      headerUserId || body?.userId || 'u-1001',
      body?.sessionId,
    );
  }

  @Put(':objectType/:objectId')
  renew(
    @Headers('x-user-id') headerUserId: string | undefined,
    @Param('objectType') objectType: string,
    @Param('objectId', IdPipe) objectId: number,
    @Body() body: ReleaseBody | undefined,
  ) {
    return this.locksService.renew(
      LocksService.normalizeType(objectType),
      objectId,
      headerUserId || body?.userId || 'u-1001',
      body?.token || '',
      body?.sessionId,
    );
  }

  @Delete(':objectType/:objectId')
  release(
    @Headers('x-user-id') headerUserId: string | undefined,
    @Param('objectType') objectType: string,
    @Param('objectId', IdPipe) objectId: number,
    @Body() body: ReleaseBody | undefined,
  ) {
    return this.locksService.release(
      LocksService.normalizeType(objectType),
      objectId,
      headerUserId || body?.userId || 'u-1001',
      body?.token,
    );
  }

  @Post(':objectType/:objectId/force-unlock')
  forceUnlock(
    @Headers('x-user-id') headerActor: string | undefined,
    @Param('objectType') objectType: string,
    @Param('objectId', IdPipe) objectId: number,
    @Body() body: ForceUnlockBody | undefined,
  ) {
    return this.locksService.forceUnlock(
      LocksService.normalizeType(objectType),
      objectId,
      headerActor || body?.actorId || '',
      body?.reason || '',
    );
  }

  @Get(':objectType/:objectId')
  status(
    @Param('objectType') objectType: string,
    @Param('objectId', IdPipe) objectId: number,
  ) {
    return this.locksService.getStatus(
      LocksService.normalizeType(objectType),
      objectId,
    );
  }
}
