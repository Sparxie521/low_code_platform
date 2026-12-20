import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { hashPassword } from '../dist/auth/password.js';

const username = process.argv[2]?.trim();
if (!username || !process.env.DATABASE_URL) {
  throw new Error('请设置 DATABASE_URL，并传入现有账号名');
}

const url = new URL(process.env.DATABASE_URL);
const prisma = new PrismaClient({
  adapter: new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
  }),
});

try {
  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, username: true },
  });
  if (!user) throw new Error('账号不存在');
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  await prisma.$transaction([
    prisma.accountCredential.upsert({
      where: { userId: user.id },
      create: { userId: user.id, passwordHash },
      update: { passwordHash },
    }),
    prisma.accountSession.deleteMany({ where: { userId: user.id } }),
  ]);
  console.log(`${user.username} 的新密码：${password}`);
} finally {
  await prisma.$disconnect();
}
