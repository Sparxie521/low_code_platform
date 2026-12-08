import { Module } from '@nestjs/common';

import { AccountsModule } from '../accounts/accounts.module';
import { CommonModule } from '../common/common.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EngineController } from './engine.controller';
import { EngineService } from './engine.service';

@Module({
  imports: [PrismaModule, AccountsModule, CommonModule],
  controllers: [EngineController],
  providers: [EngineService],
})
export class EngineModule {}
