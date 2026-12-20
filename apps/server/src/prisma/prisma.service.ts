import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

/** 从 DATABASE_URL 解析连接参数，兼容本地与 Docker Compose。 */
function connectionFromEnv() {
  const raw = process.env.DATABASE_URL;
  if (raw) {
    try {
      const url = new URL(raw);
      return {
        host: url.hostname,
        port: Number(url.port || 3306),
        user: decodeURIComponent(url.username) || 'root',
        password: decodeURIComponent(url.password) || '',
        database: url.pathname.replace(/^\//, '') || 'lowcode_dev',
      };
    } catch {
      // 忽略非法 URL，走下面的默认值
    }
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '123456',
    database: process.env.DB_NAME || 'lowcode_dev',
  };
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    const connection = connectionFromEnv();
    const configuredLimit = Number(process.env.DB_POOL_SIZE);
    const connectionLimit =
      Number.isSafeInteger(configuredLimit) && configuredLimit > 0
        ? configuredLimit
        : 10;
    const adapter = new PrismaMariaDb({
      ...connection,
      allowPublicKeyRetrieval: true,
      connectionLimit,
      minimumIdle: Math.min(connectionLimit, 8),
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }
}
