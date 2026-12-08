import { Module } from '@nestjs/common';

import { AccountsModule } from '../accounts/accounts.module';
import { CommonModule } from '../common/common.module';
import { LocksModule } from '../locks/locks.module';
import { PrismaModule } from '../prisma/prisma.module';
import { FormsController } from './forms.controller';
import { FormsService } from './forms.service';

@Module({
  imports: [PrismaModule, LocksModule, AccountsModule, CommonModule],
  controllers: [FormsController],
  providers: [FormsService],
})
export class FormsModule {}
