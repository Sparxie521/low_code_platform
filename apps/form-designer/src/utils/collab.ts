/**
 * 编辑锁 + 用户标识（V04，对接后端锁接口）
 * 契约：POST/PUT/DELETE /api/forms/:id/lock，:id 必须是数据库真实表单 id（正整数）
 * Body 带 userId + token；加锁返回 { token, leaseMs: 60000 }，续约/解锁都要带 token
 * 被占 423，版本过期 409；解锁时锁不存在返回 404（退出清理直接忽略）
 */

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';
const USERNAME_KEY = 'form_designer_username';

/** 后端用户（GET /api/users 返回） */
export interface UserInfo {
  id: string | number;
  username: string;
  realName: string;
  role: string;
  status: string;
  departmentName?: string;
}

/**
 * 内置 Mock 用户（后端 /api/users 不可用时兜底，至少保证身份下拉框有数据）
 * 按测试计划四类角色组织：设计者 / 申请人 / 审批人 / 管理员。
 */
const MOCK_USERS: UserInfo[] = [
  // === 表单设计者 ===
  {
    id: 'designer',
    username: 'designer',
    realName: '设计者',
    role: '设计者',
    status: 'active',
    departmentName: '软件学院',
  },

  // === 申请人（发起审批） ===
  {
    id: 'applicant1',
    username: 'applicant1',
    realName: '申请人甲',
    role: '申请人',
    status: 'active',
    departmentName: '软件学院',
  },
  {
    id: 'applicant2',
    username: 'applicant2',
    realName: '申请人乙',
    role: '申请人',
    status: 'active',
    departmentName: '计算机学院',
  },

  // === 审批人 ===
  {
    id: 'approver1',
    username: 'approver1',
    realName: '审批员甲',
    role: '审批人·导师',
    status: 'active',
    departmentName: '软件学院',
  },
  {
    id: 'approver2',
    username: 'approver2',
    realName: '审批员乙',
    role: '审批人·院系领导',
    status: 'active',
    departmentName: '研究生院',
  },
  {
    id: 'approver3',
    username: 'approver3',
    realName: '审批员丙',
    role: '审批人·设备管理员',
    status: 'active',
    departmentName: '后勤处',
  },
  {
    id: 'approver4',
    username: 'approver4',
    realName: '审批员丁',
    role: '审批人·设备负责人',
    status: 'active',
    departmentName: '软件学院',
  },

  // === 管理员 ===
  {
    id: 'admin',
    username: 'admin',
    realName: '系统管理员',
    role: '管理员',
    status: 'active',
    departmentName: '信息中心',
  },
];

/** 尝试把任意 JSON 对象映射为 UserInfo，字段对不上就用默认值兜底 */
function normalizeUser(raw: Record<string, unknown>, idx: number): UserInfo {
  // 后端实际返回 { id, name, role }；workflow.users 返回 { id, name, role }
  const id = (raw.id ?? raw.username ?? `mock_${idx}`) as string | number;
  const realName = (raw.realName ?? raw.name ?? raw.real_name ?? String(id)) as string;
  const username = (raw.username ?? raw.name ?? String(id)) as string;
  const role = (raw.role ?? '学生') as string;
  const status = (raw.status ?? 'active') as string;
  const departmentName = raw.departmentName as string | undefined;
  return { id, username, realName, role, status, departmentName };
}

/** 拉取用户列表（身份选择数据源）。后端不可用时兜底返回 Mock 列表 */
export async function fetchUsers(): Promise<UserInfo[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/users`);
    if (res.ok) {
      const data = await res.json().catch(() => []);
      if (Array.isArray(data) && data.length > 0) {
        return data.map((item, idx) => normalizeUser(item as Record<string, unknown>, idx));
      }
    }
  } catch {
    // 网络错误：兜底
  }
  return MOCK_USERS;
}

/**
 * 当前身份 username（后端写接口要求 x-user-id 是用户表里的真实 username，
 * 随机匿名 id 会 401 "当前用户不存在或未登录"）。
 * 未选择时返回 null —— 写请求/锁等身份就绪后再发起。
 */
export function getUsername(): string | null {
  return localStorage.getItem(USERNAME_KEY);
}

/**
 * 表单写入/加锁使用的身份（R01/R02）：设计器身份 → 工作台当前身份 → admin。
 * 统一工作台里没有单独设置 form_designer_username 时也能带上合法 x-user-id。
 */
export function getFormActor(): string {
  try {
    return getUsername() || localStorage.getItem('workspace_current_user') || 'admin';
  } catch {
    return 'admin';
  }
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
