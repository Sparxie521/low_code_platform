import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import { ApiError } from '../common/api-error';

export type LockObjectType = 'form' | 'flow';

const LOCK_LEASE_MS = 60_000; // 需求建议默认 60 秒，前端 10 秒心跳续约

export interface LockResult {
  objectType: LockObjectType;
  objectId: number;
  ownerId: string;
  token: string;
  leaseMs: number;
  expireAt: string;
  message: string;
}

@Injectable()
export class LocksService {
  constructor(private readonly prisma: PrismaService) {}

  static normalizeType(value: string): LockObjectType {
    if (value === 'form' || value === 'forms') return 'form';
    if (value === 'flow' || value === 'flows') return 'flow';
    throw new ApiError('VALIDATION_ERROR', '不支持的加锁对象类型', [
      { field: 'objectType', reason: `收到 "${value}"，只支持 form/flow` },
    ]);
  }

  async acquire(
    objectType: LockObjectType,
    objectId: number,
    userId: string,
    sessionId?: string,
  ): Promise<LockResult> {
    await this.assertObjectExists(objectType, objectId);
    const now = new Date();
    const expireAt = new Date(now.getTime() + LOCK_LEASE_MS);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await this.prisma.editLock.findUnique({
        where: { objectType_objectId: { objectType, objectId } },
      });

      if (!current) {
        try {
          const created = await this.prisma.editLock.create({
            data: {
              objectType,
              objectId,
              ownerId: userId,
              token: randomUUID(),
              sessionId,
              leaseExpireAt: expireAt,
            },
          });
          return this.toResult(created);
        } catch (error) {
          if ((error as { code?: string }).code === 'P2002' && attempt === 0)
            continue;
          throw error;
        }
      }

      if (current.ownerId !== userId && current.leaseExpireAt > now) {
        throw new ApiError('EDIT_LOCK_CONFLICT', '该对象正在被他人编辑', [
          {
            field: `${objectType}.${objectId}`,
            reason: `当前持有者 ${current.ownerId}，租约到期时间 ${current.leaseExpireAt.toISOString()}`,
            suggestion: '请等待对方退出，或联系管理员强制解锁',
          },
        ]);
      }

      // 同一用户重复获取视为续约；过期锁允许抢占。用条件更新避免并发同时抢占。
      // 同用户、未过期时保留原 token：React StrictMode 会重复挂载锁生命周期，
      // 若每次续约都换 token，先发出的请求晚返回时会覆盖新 token，导致保存误报 423。
      const keepToken =
        current.ownerId === userId && current.leaseExpireAt > now;
      const updated = await this.prisma.editLock.updateMany({
        where: {
          id: current.id,
          OR: [{ ownerId: userId }, { leaseExpireAt: { lte: now } }],
        },
        data: {
          ownerId: userId,
          token: keepToken ? current.token : randomUUID(),
          sessionId,
          leaseExpireAt: expireAt,
        },
      });
      if (updated.count === 0) {
        throw new ApiError('EDIT_LOCK_CONFLICT', '该对象正在被他人编辑', [
          {
            field: `${objectType}.${objectId}`,
            reason: '并发获取锁失败，请刷新后重试',
          },
        ]);
      }
      const fresh = await this.prisma.editLock.findUnique({
        where: { objectType_objectId: { objectType, objectId } },
      });
      return this.toResult(fresh!);
    }

    throw new ApiError('EDIT_LOCK_CONFLICT', '并发获取锁失败，请重试');
  }

  async renew(
    objectType: LockObjectType,
    objectId: number,
    userId: string,
    token: string,
    sessionId?: string,
  ): Promise<LockResult> {
    const current = await this.prisma.editLock.findUnique({
      where: { objectType_objectId: { objectType, objectId } },
    });
    if (!current) {
      throw new ApiError(
        'EDIT_LOCK_INVALID',
        '编辑锁不存在或已释放，请重新获取',
        [{ field: `${objectType}.${objectId}`, reason: '未找到有效锁' }],
      );
    }
    if (current.ownerId !== userId || current.token !== token) {
      throw new ApiError(
        'EDIT_LOCK_INVALID',
        '锁标识不匹配，请刷新后重新获取锁',
        [{ field: 'lockToken', reason: '当前用户或锁标识与持有者不一致' }],
      );
    }
    if (current.sessionId && sessionId && current.sessionId !== sessionId) {
      throw new ApiError('EDIT_LOCK_INVALID', '登录会话已变化，编辑锁已失效', [
        { field: 'sessionId', reason: '锁绑定的是旧会话' },
      ]);
    }
    const now = new Date();
    const updated = await this.prisma.editLock.updateMany({
      where: {
        id: current.id,
        ownerId: userId,
        token,
        leaseExpireAt: { gt: now },
      },
      data: { leaseExpireAt: new Date(now.getTime() + LOCK_LEASE_MS) },
    });
    if (updated.count === 0) {
      throw new ApiError('EDIT_LOCK_INVALID', '编辑锁已过期，请重新获取', [
        { field: `${objectType}.${objectId}`, reason: '租约已到期' },
      ]);
    }
    const fresh = await this.prisma.editLock.findUnique({
      where: { id: current.id },
    });
    return this.toResult(fresh!, '续约成功');
  }

  /** 保存前校验：锁不存在、已过期、非本人或 token 不匹配都拒绝。 */
  async assertHeld(
    objectType: LockObjectType,
    objectId: number,
    userId: string,
    token: string,
  ): Promise<void> {
    const current = await this.prisma.editLock.findUnique({
      where: { objectType_objectId: { objectType, objectId } },
    });
    if (!current) {
      throw new ApiError('EDIT_LOCK_INVALID', '未持有编辑锁，不能保存', [
        { field: 'lockToken', reason: '该对象当前没有有效编辑锁' },
      ]);
    }
    if (current.ownerId !== userId || current.token !== token) {
      throw new ApiError(
        'EDIT_LOCK_INVALID',
        '锁已失效或不属于当前用户，保存被拒绝',
        [{ field: 'lockToken', reason: '锁标识不匹配' }],
      );
    }
    if (current.leaseExpireAt <= new Date()) {
      throw new ApiError('EDIT_LOCK_INVALID', '编辑锁已过期，保存被拒绝', [
        {
          field: 'lockToken',
          reason: `租约已于 ${current.leaseExpireAt.toISOString()} 到期`,
        },
      ]);
    }
  }

  async release(
    objectType: LockObjectType,
    objectId: number,
    userId: string,
    token?: string,
  ): Promise<{ message: string }> {
    const current = await this.prisma.editLock.findUnique({
      where: { objectType_objectId: { objectType, objectId } },
    });
    if (!current) {
      throw new ApiError('RESOURCE_NOT_FOUND', '编辑锁不存在或已释放', [
        {
          field: `${objectType}.${objectId}`,
          reason: '没有可释放的锁，可能已到期或已被解锁',
        },
      ]);
    }
    if (current.ownerId !== userId || (token && current.token !== token)) {
      throw new ApiError('EDIT_LOCK_CONFLICT', '不能释放他人的编辑锁', [
        { field: 'lockToken', reason: '当前用户不是锁持有者' },
      ]);
    }
    await this.prisma.editLock.delete({ where: { id: current.id } });
    // 普通解锁同样留痕：记录持有者与释放时间（V04 六项记录中的“释放时间”）
    await this.prisma.auditLog.create({
      data: {
        actorId: userId,
        action: 'LOCK_RELEASE',
        objectType,
        objectId: String(objectId),
        detail: {
          ownerId: current.ownerId,
          releasedAt: new Date().toISOString(),
        },
      },
    });
    return { message: '解锁成功' };
  }

  /** 管理员强制解锁，必须留痕。 */
  async forceUnlock(
    objectType: LockObjectType,
    objectId: number,
    actorId: string,
    reason: string,
  ): Promise<{ message: string }> {
    await this.assertAdmin(actorId);
    const current = await this.prisma.editLock.findUnique({
      where: { objectType_objectId: { objectType, objectId } },
    });
    if (current) {
      await this.prisma.editLock.delete({ where: { id: current.id } });
    }
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'FORCE_UNLOCK',
        objectType,
        objectId: String(objectId),
        detail: {
          reason: reason || '未填写原因',
          previousOwner: current?.ownerId ?? null,
          previousToken: current?.token ?? null,
          leaseExpireAt: current?.leaseExpireAt?.toISOString() ?? null,
        },
      },
    });
    return { message: '强制解锁成功，已记录审计日志' };
  }

  async getStatus(objectType: LockObjectType, objectId: number) {
    const current = await this.prisma.editLock.findUnique({
      where: { objectType_objectId: { objectType, objectId } },
    });
    if (!current || current.leaseExpireAt <= new Date()) {
      return { locked: false, objectType, objectId };
    }
    return {
      locked: true,
      objectType,
      objectId,
      ownerId: current.ownerId,
      expireAt: current.leaseExpireAt.toISOString(),
    };
  }

  private async assertObjectExists(
    objectType: LockObjectType,
    objectId: number,
  ) {
    if (objectType === 'form') {
      const form = await this.prisma.formDefinition.findUnique({
        where: { id: objectId },
      });
      if (!form) throw new ApiError('RESOURCE_NOT_FOUND', '表单不存在');
      return;
    }
    const flow = await this.prisma.flowDefinition.findUnique({
      where: { id: objectId },
    });
    if (!flow) throw new ApiError('RESOURCE_NOT_FOUND', '流程定义不存在');
  }

  private async assertAdmin(actorId: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: actorId },
          ...(Number.isInteger(Number(actorId))
            ? [{ id: Number(actorId) }]
            : []),
        ],
      },
    });
    if (!user || user.role !== 'admin' || user.status !== 'ACTIVE') {
      throw new ApiError('FORBIDDEN', '只有管理员可以强制解锁');
    }
  }

  private toResult(
    lock: {
      objectType: string;
      objectId: number;
      ownerId: string;
      token: string;
      leaseExpireAt: Date;
    },
    message = '锁定成功',
  ): LockResult {
    return {
      message,
      objectType: lock.objectType as LockObjectType,
      objectId: lock.objectId,
      ownerId: lock.ownerId,
      token: lock.token,
      leaseMs: LOCK_LEASE_MS,
      expireAt: lock.leaseExpireAt.toISOString(),
    };
  }
}
