import { Module } from '@nestjs/common';
import { CodegenService } from './codegen.service';
import { CodegenController } from './codegen.controller';

@Module({
  providers: [CodegenService],
  controllers: [CodegenController],
})
export class CodegenModule {}
