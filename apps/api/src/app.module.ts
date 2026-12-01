import { Module } from '@nestjs/common';

import { AppController } from './app.controller';
import { AppService } from './app.service';
import { WorkflowModule } from './workflow/workflow.module';

/**
 * 第 1 周：健康检查。
 * 第 6 周：加了演示级的流程引擎接口（发起 / 待办 / 审批 / 实例详情），
 * 数据放内存，D 的 Prisma 合进来后替换 WorkflowService 的存储实现即可。
 */
@Module({
  imports: [WorkflowModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
