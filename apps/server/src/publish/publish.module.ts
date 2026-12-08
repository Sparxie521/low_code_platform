import { Module } from '@nestjs/common';

import { AccountsModule } from '../accounts/accounts.module';
import { CommonModule } from '../common/common.module';
import { PrismaModule } from '../prisma/prisma.module';
import { HistoryService } from './history.service';
import { PublishController } from './publish.controller';
import { PublishService } from './publish.service';

@Module({
  imports: [PrismaModule, CommonModule, AccountsModule],
  controllers: [PublishController],
  providers: [PublishService, HistoryService],
  exports: [PublishService, HistoryService],
})
export class PublishModule {}
