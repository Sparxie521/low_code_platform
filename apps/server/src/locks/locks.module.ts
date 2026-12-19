import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { LocksController } from './locks.controller';
import { LocksService } from './locks.service';

@Module({
  imports: [PrismaModule],
  controllers: [LocksController],
  providers: [LocksService],
  exports: [LocksService],
})
export class LocksModule {}
