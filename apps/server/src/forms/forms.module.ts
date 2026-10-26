import { Module } from '@nestjs/common';
import { FormsService } from './forms.service';
import { FormsController } from './forms.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule], // 加上这一行，关键！
  controllers: [FormsController],
  providers: [FormsService],
})
export class FormsModule {}