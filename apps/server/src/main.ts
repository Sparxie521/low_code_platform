import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();

  // 配置 Swagger 文档
  const config = new DocumentBuilder()
    .setTitle('低代码平台 API')
    .setDescription('表单与流程设计器后端接口')
    .setVersion('1.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);

  // 访问路径设为 /api-docs
  SwaggerModule.setup('api-docs', app, document);

  await app.listen(3000);
}
bootstrap();
