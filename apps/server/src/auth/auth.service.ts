import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { verifyPassword } from './password';

const userFields = { id: true, username: true, status: true } as const;

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  readonly passwordMode =
    (process.env.AUTH_MODE ??
      (process.env.NODE_ENV === 'production' ? 'password' : 'demo')) !== 'demo';
  private readonly secureCookie =
    (process.env.AUTH_COOKIE_SECURE ??
      String(process.env.NODE_ENV === 'production')) === 'true';
  readonly cookieName = this.secureCookie
    ? '__Host-lowcode_session'
    : 'lowcode_session';
  readonly cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: this.secureCookie,
    path: '/',
  } as const;
  private readonly ttl =
    Number(process.env.AUTH_SESSION_TTL_SECONDS ?? 8 * 60 * 60) * 1000;
  private pendingPasswords = 0;

  constructor(private readonly prisma: PrismaService) {
    if (!Number.isSafeInteger(this.ttl) || this.ttl < 1000) {
      throw new Error('AUTH_SESSION_TTL_SECONDS 必须为正整数');
    }
  }

  private readToken(req: Request) {
    const prefix = `${this.cookieName}=`;
    const value = req.headers.cookie
      ?.split(';')
      .map((item) => item.trim())
      .find((item) => item.startsWith(prefix))
      ?.slice(prefix.length);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
  }

  async authenticate(req: Request) {
    const token = this.readToken(req);
    if (!token) return null;
    const session = await this.prisma.accountSession.findUnique({
      where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } },
      select: { user: { select: userFields } },
    });
    return session?.user.status === 'ACTIVE' ? session.user.username : null;
  }

  async login(
    req: Request,
    input?: { username?: unknown; password?: unknown },
  ) {
    if (!this.passwordMode) throw new ApiError('RESOURCE_NOT_FOUND');
    const username =
      typeof input?.username === 'string' ? input.username.trim() : '';
    const password = typeof input?.password === 'string' ? input.password : '';
    if (
      !username ||
      username.length > 64 ||
      !password ||
      Buffer.byteLength(password) > 1024
    ) {
      throw new ApiError('VALIDATION_ERROR', '请输入账号和密码');
    }
    if (this.pendingPasswords >= 2) throw new ApiError('RATE_LIMITED');
    this.pendingPasswords++;
    try {
      const user = await this.prisma.user.findUnique({
        where: { username },
        select: {
          ...userFields,
          credential: { select: { passwordHash: true } },
        },
      });
      const valid = await verifyPassword(
        password,
        user?.credential?.passwordHash,
      );
      if (!valid || user?.status !== 'ACTIVE') {
        throw new ApiError('UNAUTHENTICATED', '账号或密码错误');
      }
      const token = randomBytes(32).toString('base64url');
      const previous = this.readToken(req);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + this.ttl);
      await this.prisma.$transaction(async (tx) => {
        const [credential] = await tx.$queryRaw<
          Array<{ passwordHash: string }>
        >`
          SELECT passwordHash FROM AccountCredential WHERE userId = ${user.id} FOR UPDATE
        `;
        if (credential?.passwordHash !== user.credential?.passwordHash) {
          throw new ApiError('UNAUTHENTICATED', '账号或密码错误');
        }
        await tx.accountSession.deleteMany({
          where: {
            OR: [
              { expiresAt: { lte: now } },
              ...(previous ? [{ tokenHash: tokenHash(previous) }] : []),
            ],
          },
        });
        await tx.accountSession.create({
          data: { userId: user.id, tokenHash: tokenHash(token), expiresAt },
        });
      });
      return { username: user.username, token, maxAge: this.ttl };
    } finally {
      this.pendingPasswords--;
    }
  }

  async logout(req: Request) {
    const token = this.readToken(req);
    if (token)
      await this.prisma.accountSession.deleteMany({
        where: { tokenHash: tokenHash(token) },
      });
  }
}
