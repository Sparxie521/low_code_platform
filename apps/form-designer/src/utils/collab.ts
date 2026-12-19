/**
 * 编辑锁 + 用户标识（V04，对接张馨悦的锁接口）
 * 契约：POST/PUT/DELETE /api/forms/:id/lock，:id 必须是数据库真实表单 id（正整数）
 * Body 带 userId + token；加锁返回 { token, leaseMs: 60000 }，续约/解锁都要带 token
 * 被占 423，版本过期 409；解锁时锁不存在返回 404（退出清理直接忽略）
 */

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';
const USERNAME_KEY = 'form_designer_username';

/** 后端用户（GET /api/users 返回） */
export interface UserInfo {
  id: number;
  username: string;
  realName: string;
  role: string;
  status: string;
  departmentName?: string;
}

/**
 * 当前身份 username（后端写接口要求 x-user-id 是用户表里的真实 username，
 * 随机匿名 id 会 401 "当前用户不存在或未登录"）。
 * 未选择时返回 null —— 写请求/锁等身份就绪后再发起。
 */
export function getUsername(): string | null {
  return localStorage.getItem(USERNAME_KEY);
}

export function setUsername(name: string | null): void {
  if (name === null) {
    localStorage.removeItem(USERNAME_KEY);
  } else {
    localStorage.setItem(USERNAME_KEY, name);
  }
  // 通知锁生命周期等依赖身份的逻辑重建
  window.dispatchEvent(new Event('form-user-changed'));
}

/** 拉取用户列表（身份选择数据源） */
export async function fetchUsers(): Promise<UserInfo[]> {
  const res = await fetch(`${API_BASE_URL}/api/users`);
  if (!res.ok) return [];
  const data = await res.json().catch(() => []);
  return Array.isArray(data) ? data : [];
}

export type LockResult = { ok: boolean; status: number; token?: string; leaseMs?: number };

/** 当前持有的锁 token（模块级单例，保存/draft 等写请求需要随 token 一起发） */
let currentLockToken: string | undefined;
export function setCurrentLockToken(token?: string): void {
  currentLockToken = token;
}
export function getLockToken(): string | undefined {
  return currentLockToken;
}

/** 获取编辑锁（并发只允许一人成功），成功返回 token 和租约时长 */
export async function acquireLock(formId: number, userId: string): Promise<LockResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: true, status: res.status, token: data?.token, leaseMs: data?.leaseMs };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 }; // 网络错误，不阻塞本地编辑
  }
}

/** 心跳续约（必须带 token，丢失即续约失败） */
export async function heartbeatLock(
  formId: number,
  userId: string,
  token?: string,
): Promise<LockResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify({ userId, token }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/**
 * 释放锁（退出页面时调用，keepalive 尽量送达）。
 * 锁已不存在时后端返回 404 —— 退出清理场景直接忽略。
 */
export async function releaseLock(formId: number, userId: string, token?: string): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify({ userId, token }),
      keepalive: true,
    });
  } catch {
    // 释放失败交给服务端租约超时兜底；404 说明锁已不在，同样无需处理
  }
}
