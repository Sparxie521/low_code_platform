import 'dotenv/config';
import { networkInterfaces } from 'node:os';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-error.filter';
import { MutationIdInterceptor } from './common/mutation-id.interceptor';

function lanAddresses(): string[] {
  const result: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) result.push(item.address);
    }
  }
  return result;
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new MutationIdInterceptor());
  app.enableCors();

  const config = new DocumentBuilder()
    .setTitle('低代码平台 API')
    .setDescription('表单与流程设计器后端接口')
    .setVersion('1.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api-docs', app, document);

  const port = Number(process.env.PORT || 3001);
  // 显式绑定 0.0.0.0，保证局域网/容器内其他机器可以访问（不只 localhost）
  await app.listen(port, '0.0.0.0');

  console.info(`API 已启动: http://localhost:${port}`);
  for (const ip of lanAddresses())
    console.info(`局域网访问: http://${ip}:${port}`);
  console.info(`Swagger: http://localhost:${port}/api-docs`);
}

void bootstrap();
