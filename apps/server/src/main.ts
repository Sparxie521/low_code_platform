import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module';
import { AuthService } from './auth/auth.service';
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
  const auth = app.get(AuthService);

  app.use(async (req: Request, res: Response, next: NextFunction) => {
    delete req.headers['x-session-user'];
    const path = req.path.toLowerCase().replace(/\/+$/, '');
    if (
      req.method === 'OPTIONS' ||
      !path.startsWith('/api/') ||
      path === '/api/health'
    ) {
      next();
      return;
    }
    if (auth.passwordMode) {
      delete req.headers['x-user-id'];
      const fetchSite = req.headers['sec-fetch-site'];
      if (
        !['GET', 'HEAD'].includes(req.method) &&
        fetchSite &&
        !['same-origin', 'none'].includes(String(fetchSite))
      ) {
        res.sendStatus(403);
        return;
      }
      if (
        (req.method === 'GET' && path === '/api/auth/session') ||
        (req.method === 'POST' &&
          ['/api/auth/login', '/api/auth/logout'].includes(path))
      ) {
        next();
        return;
      }
      const user = await auth.authenticate(req);
      if (user) {
        req.headers['x-user-id'] = user;
        req.headers['x-session-user'] = user;
        next();
        return;
      }
    }
    if (
      auth.passwordMode ||
      /^Bearer\s+/i.test(String(req.headers.authorization ?? ''))
    ) {
      const requestId =
        (req.headers['x-request-id'] as string | undefined)?.trim() ||
        `req-${randomUUID().slice(0, 8)}`;
      res.setHeader('x-request-id', requestId);
      res.setHeader('Cache-Control', 'no-store');
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: '登录会话无效或已过期，请重新登录',
          requestId,
          timestamp: new Date().toISOString(),
          path: req.originalUrl ?? req.url,
        },
      });
      return;
    }
    next();
  });

  // R20：H13 限流真实触发入口——按身份（x-user-id）或 IP，60 秒窗口
  // 写请求（POST/PUT/PATCH/DELETE）默认 120 次/分，读请求默认 3000 次/分；超限返回 429 RATE_LIMITED（A02）+ Retry-After
  // 读上限从 600 调到 3000：NFT-06 的 50 个隔离会话共用同一演示身份（u-1001），单会话进入待办页约 26 次读
  // （users/flows/my-todo + 各流程表单元数据），50 会话约 1300 次/分，600 会误伤正常并发（实测 429）。
  // 可用 RATE_LIMIT_WRITE / RATE_LIMIT_READ（或 RATE_LIMIT_PER_MINUTE 同时覆盖两者）调整
  const rateWindowMs = 60_000;
  const writeLimit = Math.max(
    1,
    Number(
      process.env.RATE_LIMIT_WRITE || process.env.RATE_LIMIT_PER_MINUTE || 120,
    ),
  );
  const readLimit = Math.max(
    1,
    Number(
      process.env.RATE_LIMIT_READ || process.env.RATE_LIMIT_PER_MINUTE || 3000,
    ),
  );
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      !req.path.startsWith('/api') ||
      req.path === '/api/health' ||
      req.path.startsWith('/api-docs')
    ) {
      next();
      return;
    }
    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const isLogin =
      auth.passwordMode &&
      req.method === 'POST' &&
      /^\/api\/auth\/login\/?$/i.test(req.path);
    const rateLimit = isLogin ? 10 : isWrite ? writeLimit : readLimit;
    const actor =
      (req.headers['x-user-id'] as string | undefined)?.trim() ||
      req.ip ||
      'anonymous';
    const bucketKey = `${actor}:${isLogin ? 'login' : isWrite ? 'w' : 'r'}`;
    const now = Date.now();
    let bucket = rateBuckets.get(bucketKey);
    if (!bucket || bucket.resetAt <= now) {
      // 桶过多时顺手清理过期项，避免内存无限增长
      if (rateBuckets.size > 5000) {
        for (const [key, value] of rateBuckets)
          if (value.resetAt <= now) rateBuckets.delete(key);
      }
      bucket = { count: 0, resetAt: now + rateWindowMs };
      rateBuckets.set(bucketKey, bucket);
    }
    bucket.count += 1;
    res.setHeader('x-ratelimit-limit', String(rateLimit));
    res.setHeader(
      'x-ratelimit-remaining',
      String(Math.max(0, rateLimit - bucket.count)),
    );
    if (bucket.count > rateLimit) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      const requestId =
        (req.headers['x-request-id'] as string | undefined)?.trim() ||
        `req-${randomUUID().slice(0, 8)}`;
      res.setHeader('x-request-id', requestId);
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: '请求过于频繁，请稍后再试',
          requestId,
          timestamp: new Date().toISOString(),
          path: req.originalUrl ?? req.url,
          retryAfter,
        },
      });
      return;
    }
    next();
  });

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
