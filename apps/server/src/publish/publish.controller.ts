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
import { HistoryService } from './history.service';
import { PublishService, type PublishInput } from './publish.service';

@Controller('api')
export class PublishController {
  constructor(
    private readonly publishService: PublishService,
    private readonly historyService: HistoryService,
  ) {}

  @Post('publish')
  publish(
    @Headers('x-user-id') actor: string | undefined,
    @Body() body: PublishInput,
  ) {
    return this.publishService.publish(actor, body);
  }

  @Get('publish/current')
  current(@Query('appKey') appKey: string) {
    return this.publishService.current(appKey);
  }

  @Get('publish/versions')
  versions(@Query('appKey') appKey: string) {
    return this.publishService.versions(appKey);
  }

  @Get('publish/:id')
  version(@Param('id', IdPipe) id: number) {
    return this.publishService.version(id);
  }

  @Get('history/instances')
  historyInstances(
    @Query('scope') scope?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.historyService.listInstances({ scope, page, pageSize });
  }

  @Post('history/archive')
  archive(@Headers('x-user-id') actor: string | undefined) {
    return this.historyService.archiveExpired(actor);
  }

  @Get('history/instances/:id')
  historyDetail(@Param('id', IdPipe) id: number) {
    return this.historyService.detail(id);
  }
}
