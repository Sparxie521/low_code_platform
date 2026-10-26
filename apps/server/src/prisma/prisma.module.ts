import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';  // ✅ 加上 .js

@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}