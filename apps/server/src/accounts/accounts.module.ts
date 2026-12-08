import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { DelegationsService } from './delegations.service';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

@Module({
  imports: [PrismaModule],
  controllers: [AccountsController, TransfersController],
  providers: [AccountsService, DelegationsService, TransfersService],
  exports: [AccountsService, DelegationsService, TransfersService],
})
export class AccountsModule {}
