/**
 * 编辑锁 + 用户标识（V04，对接张馨悦的锁接口）
 * 契约：POST/PUT/DELETE /api/forms/:id/lock，Body 带 userId
 * 租约 30 秒，心跳 10 秒；被占 423，版本过期 409
 */

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
const USER_ID_KEY = 'form_designer_user_id';

/**
 * 当前表单的锁标识。
 * 设计器编辑的是"当前草稿"，没有固定 formId，先用约定值；
 * 后端如果要求真实表单 id，改成保存回执里的 id 即可。
 */
export const FORM_LOCK_ID = 'default';

/** 本地匿名用户标识（无账号体系，localStorage 生成一次永久使用） */
export function getUserId(): string {
  let id = localStorage.getItem(USER_ID_KEY);
  if (!id) {
    id = `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(USER_ID_KEY, id);
  }
  return id;
}

export type LockResult = { ok: boolean; status: number };

/** 获取编辑锁（并发只允许一人成功） */
export async function acquireLock(formId: string, userId: string): Promise<LockResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 }; // 网络错误，不阻塞本地编辑
  }
}

/** 心跳续约（10 秒一次，续 30 秒租约） */
export async function heartbeatLock(formId: string, userId: string): Promise<LockResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** 释放锁（退出页面时调用，keepalive 尽量送达） */
export async function releaseLock(formId: string, userId: string): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/forms/${formId}/lock`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
      keepalive: true,
    });
  } catch {
    // 释放失败交给服务端租约超时兜底
  }
}
