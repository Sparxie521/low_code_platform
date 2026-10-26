import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { FormsModule } from './forms/forms.module';
import { FlowsModule } from './flows/flows.module'; // 必须要有这行

@Module({
  imports: [PrismaModule, FormsModule, FlowsModule], // 必须要把 FlowsModule 加进数组里
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}