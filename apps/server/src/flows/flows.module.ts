import { Module } from '@nestjs/common';

import { AccountsModule } from '../accounts/accounts.module';
import { CommonModule } from '../common/common.module';
import { LocksModule } from '../locks/locks.module';
import { PrismaModule } from '../prisma/prisma.module';
import { FlowsController } from './flows.controller';
import { FlowsService } from './flows.service';

@Module({
  imports: [PrismaModule, LocksModule, AccountsModule, CommonModule],
  controllers: [FlowsController],
  providers: [FlowsService],
})
export class FlowsModule {}
