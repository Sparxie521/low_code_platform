import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  constructor() {
    const adapter = new PrismaMariaDb({
      host: 'localhost',
      port: 3306,
      user: 'root',
      password: '123456',
      database: 'lowcode_dev',
      allowPublicKeyRetrieval: true, // 👈 核心抢救代码，允许索要公钥
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }
}
