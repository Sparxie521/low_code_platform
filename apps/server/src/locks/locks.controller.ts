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

import { ApiError } from '../common/api-error';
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
      this.requireActor(headerUserId, body?.userId),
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
      this.requireActor(headerUserId, body?.userId),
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
      this.requireActor(headerUserId, body?.userId),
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
      this.requireActor(headerActor, body?.actorId),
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

  /** 锁操作必须显式提供身份，不能用演示账号兜底。 */
  private requireActor(headerActor?: string, bodyActor?: string): string {
    const actor = (headerActor || bodyActor || '').trim();
    if (!actor) {
      throw new ApiError(
        'UNAUTHENTICATED',
        '缺少当前用户身份，不能操作编辑锁',
        [
          {
            field: 'x-user-id',
            reason: '锁操作必须提供用户身份',
            suggestion: '请先选择设计者身份后重试',
          },
        ],
      );
    }
    return actor;
  }
}
