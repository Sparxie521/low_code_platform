import { Module } from '@nestjs/common';

import { AppController } from './app.controller';
import { AppService } from './app.service';

/**
 * 第 1 周只挂一个健康检查接口，用来验证"后端能起来、前端能代理过来"。
 * 第 2 周 D 会在这里加：表单 / 流程的 CRUD 模块、Ajv 校验、Swagger。
 */
@Module({
  imports: [],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
