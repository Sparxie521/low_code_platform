import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-error.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // 统一前缀：前端所有请求走 /api/*，Vite 开发代理也按这个约定转发
  app.setGlobalPrefix('api');
  app.enableCors({ origin: true });
  // 统一错误响应契约 A02
  app.useGlobalFilters(new ApiExceptionFilter());

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);

  console.info(`[server] http://localhost:${port}/api/health`);
}

void bootstrap();
