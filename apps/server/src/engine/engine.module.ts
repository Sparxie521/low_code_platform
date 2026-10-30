import { Module } from '@nestjs/common';
import { EngineService } from './engine.service';
import { EngineController } from './engine.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule], // 关键：引入数据库模块
  controllers: [EngineController],
  providers: [EngineService],
})
export class EngineModule {}
