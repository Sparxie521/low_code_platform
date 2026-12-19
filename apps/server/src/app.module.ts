import { Module } from '@nestjs/common';

import { AccountsModule } from './accounts/accounts.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CodegenModule } from './codegen/codegen.module';
import { CommonModule } from './common/common.module';
import { EngineModule } from './engine/engine.module';
import { FlowsModule } from './flows/flows.module';
import { FormsModule } from './forms/forms.module';
import { LocksModule } from './locks/locks.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublishModule } from './publish/publish.module';

@Module({
  imports: [
    PrismaModule,
    CommonModule,
    AccountsModule,
    FormsModule,
    FlowsModule,
    EngineModule,
    CodegenModule,
    LocksModule,
    PublishModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
