/**
 * 运行时配置：支持从 URL query 或 localStorage 读取，用于 iframe 嵌入主应用时
 * 动态传入表单字段列表和后端 API 地址，避免硬编码。
 *
 * 主应用 iframe src 示例：
 *   http://localhost:5174?api=http://10.101.181.132:3000&fields=%5B%7B%22name%22%3A%22days%22%2C%22label%22%3A%22%E5%A4%A9%E6%95%B0%22%7D%5D
 */

import { FORM_FIELDS as DEFAULT_FORM_FIELDS, type FormField } from './data/orgMock';
import type { FlowCanvasEdge, FlowCanvasNode, FlowMeta } from './dsl';

const API_BASE_KEY = 'platform-flow-api-base';
const FIELDS_KEY = 'platform-flow-fields';
const USER_ID_KEY = 'platform-flow-user-id';
const DEFAULT_API_BASE = 'http://localhost:3000';
/** 与后端默认值一致，馨悦那边不带头默认成这个 */
const DEFAULT_USER_ID = 'u-1001';

/** 运行时配置变更事件（URL / postMessage 推送后触发，编辑器据此刷新字段列表） */
export const RUNTIME_CONFIG_EVENT = 'flow-designer:config-changed';

function readQueryParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get(key);
  return raw?.trim() ? raw : null;
}

function readJSONQuery<T>(key: string): T | null {
  const raw = readQueryParam(key);
  if (!raw) return null;
  // URLSearchParams 已解码；若主应用多编码了一层，再兜底解码一次
  const candidates = [raw];
  try {
    const again = decodeURIComponent(raw);
    if (again !== raw) candidates.push(again);
  } catch {
    // raw 中含非法百分号序列时忽略
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // 尝试下一个候选
    }
  }
  return null;
}

/**
 * 归一化外部传入的表单字段：只要求 name，label 缺省用 name；
 * type / required / options / rules 原样保留，非法项丢弃，重名去重。
 */
export function normalizeFormFields(input: unknown): FormField[] {
  if (!Array.isArray(input)) return [];
  const result: FormField[] = [];
  const seen = new Set<string>();

  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const field: FormField = {
      name,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : name,
    };
    if (typeof item.type === 'string' && item.type.trim()) {
      field.type = item.type.trim();
    }
    if (typeof item.required === 'boolean') {
      field.required = item.required;
    }
    if (Array.isArray(item.options)) {
      const options = item.options.filter((opt) => {
        if (typeof opt === 'string') return opt.trim().length > 0;
        return Boolean(opt) && typeof opt === 'object';
      });
      if (options.length > 0) field.options = options as FormField['options'];
    }
    if (item.rules !== undefined) {
      field.rules = item.rules;
    }
    result.push(field);
  }

  return result;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * 读取后端 API 基址，优先级：URL ?api= → localStorage → 默认 localhost:3000。
 * 返回值不带末尾斜杠。
 */
export function getApiBase(): string {
  const fromQuery = readQueryParam('api');
  if (fromQuery) return stripTrailingSlash(fromQuery);

  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem(API_BASE_KEY);
    if (cached?.trim()) return stripTrailingSlash(cached);
  }

  return DEFAULT_API_BASE;
}

/**
 * 读取表单字段列表，优先级：URL ?fields= → postMessage 推送（写入 localStorage）→ orgMock 默认。
 */
export function getFormFields(): FormField[] {
  const fromQuery = normalizeFormFields(readJSONQuery<unknown>('fields'));
  if (fromQuery.length > 0) return fromQuery;

  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem(FIELDS_KEY);
    if (cached) {
      try {
        const parsed = normalizeFormFields(JSON.parse(cached));
        if (parsed.length > 0) return parsed;
      } catch {
        // 忽略损坏的缓存
      }
    }
  }

  return DEFAULT_FORM_FIELDS;
}

/**
 * 读取当前用户 ID，优先级：URL ?user= → localStorage → 默认 u-1001。
 * 馨悦后端 x-user-id 未传时默认 u-1001，保持一致。
 */
export function getUserId(): string {
  const fromQuery = readQueryParam('user') ?? readQueryParam('assignee');
  if (fromQuery?.trim()) return fromQuery.trim();

  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem(USER_ID_KEY);
    if (cached?.trim()) return cached.trim();
  }

  return DEFAULT_USER_ID;
}

/** mount 时把 URL 参数写入 localStorage，后续刷新或独立打开也能用上。 */
export function persistRuntimeConfig(): void {
  if (typeof localStorage === 'undefined') return;

  const api = readQueryParam('api');
  if (api) {
    localStorage.setItem(API_BASE_KEY, stripTrailingSlash(api));
  }

  const fields = normalizeFormFields(readJSONQuery<unknown>('fields'));
  if (fields.length > 0) {
    localStorage.setItem(FIELDS_KEY, JSON.stringify(fields));
  }

  const user = readQueryParam('user') ?? readQueryParam('assignee');
  if (user?.trim()) {
    localStorage.setItem(USER_ID_KEY, user.trim());
  }
}

/**
 * 默认允许的 postMessage origin（localhost / 127.0.0.1 任意端口 + 同 origin 自举）。
 * 部署后若主应用域名不是 localhost，需设置 VITE_FLOW_DESIGNER_ORIGINS 环境变量覆盖
 * （逗号分隔，例："https://web.example.com,https://admin.example.com"）。
 * 显式配 "*" 表示放行所有 origin（开发期应急，生产勿用）。
 */
const DEFAULT_ALLOWED_ORIGINS = [
  /^https?:\/\/localhost(?::\d+)?$/,
  /^https?:\/\/127\.0\.0\.1(?::\d+)?$/,
];

function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  if (typeof window !== 'undefined' && origin === window.location.origin) return true;
  const env = (import.meta.env.VITE_FLOW_DESIGNER_ORIGINS as string | undefined)?.trim();
  const allowed =
    env && env.length > 0
      ? env
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      : null;

  // 星号兜底（开发应急），但仍要拒绝 event.source 不是 Window 的伪造消息
  if (allowed?.some((o) => o === '*')) return true;

  // 精确命中环境变量白名单
  if (allowed && allowed.length > 0) {
    return allowed.includes(origin);
  }

  // 默认放行 localhost / 127.0.0.1
  return DEFAULT_ALLOWED_ORIGINS.some((re) => re.test(origin));
}

/**
 * postMessage 桥接：主应用若担心 URL 长度（字段多、rules 长），可在 iframe onload 后推送
 *
 *   iframe.contentWindow.postMessage(
 *     { type: 'flow-designer:init', payload: { api: 'http://...:3000', fields: [...] } },
 *     '*',
 *   );
 *
 * 设计器收到后写入 localStorage 并回执 { type: 'flow-designer:ready' }。
 * 返回清理函数。
 */
export function initRuntimeConfigBridge(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onMessage = (event: MessageEvent) => {
    // 安全校验第一层：只接受来自 Window 的消息（拒绝伪造 source）
    const sourceIsWindow = typeof event.source !== 'undefined' && event.source !== null;
    if (!sourceIsWindow) return;

    // 安全校验第二层：origin 白名单
    if (!isOriginAllowed(event.origin)) return;

    const data = event.data as { type?: unknown; payload?: unknown } | null;
    if (!data || typeof data !== 'object' || data.type !== 'flow-designer:init') return;

    const payload = (data.payload ?? {}) as { api?: unknown; fields?: unknown; user?: unknown };
    let changed = false;

    if (typeof payload.api === 'string' && payload.api.trim()) {
      localStorage.setItem(API_BASE_KEY, stripTrailingSlash(payload.api.trim()));
      changed = true;
    }

    if (typeof payload.user === 'string' && payload.user.trim()) {
      localStorage.setItem(USER_ID_KEY, payload.user.trim());
      changed = true;
    }

    // 显式传了空数组表示「清空外部字段」，回退到默认 mock
    if (Array.isArray(payload.fields)) {
      const fields = normalizeFormFields(payload.fields);
      if (fields.length > 0) {
        localStorage.setItem(FIELDS_KEY, JSON.stringify(fields));
      } else {
        localStorage.removeItem(FIELDS_KEY);
      }
      changed = true;
    }

    if (changed && typeof window !== 'undefined') {
      // 清掉 URL 上的同名参数，否则下次读取仍以 URL 为准，推送的配置会被覆盖
      const url = new URL(window.location.href);
      if (typeof payload.api === 'string' && payload.api.trim()) {
        url.searchParams.delete('api');
      }
      if (Array.isArray(payload.fields)) {
        url.searchParams.delete('fields');
      }
      window.history.replaceState(null, '', url.toString());
      window.dispatchEvent(new Event(RUNTIME_CONFIG_EVENT));
    }

    const source = event.source as Window | null;
    if (source) {
      source.postMessage(
        {
          type: 'flow-designer:ready',
          payload: { api: getApiBase(), fieldCount: getFormFields().length },
        },
        event.origin && event.origin !== 'null' ? event.origin : '*',
      );
    }
  };

  window.addEventListener('message', onMessage);
  if (window.parent !== window && document.referrer) {
    window.parent.postMessage({ type: 'flow-designer:ready' }, new URL(document.referrer).origin);
  }
  return () => window.removeEventListener('message', onMessage);
}

/** 订阅运行时配置变更（URL 参数 / postMessage 任意一路生效后都会触发） */
export function onRuntimeConfigChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(RUNTIME_CONFIG_EVENT, callback);
  return () => window.removeEventListener(RUNTIME_CONFIG_EVENT, callback);
}

/** 供主应用使用：把表单字段数组编码成 URL query 字符串片段。 */
export function encodeFieldsForQuery(fields: FormField[]): string {
  return `fields=${encodeURIComponent(JSON.stringify(fields))}`;
}

/** 设计器本地草稿：画布节点 / 连线 / 流程元信息 + 保存时间 */
export interface FlowDraft {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  meta: FlowMeta;
  boundForm?: { name: string; fields: FormField[] };
  publishedFormId?: number;
  server?: { api: string; id: number; revision: number; user: string };
  savedAt: string;
}

const DRAFT_KEY = 'platform-flow-draft';

/** 读取本地草稿，损坏或不存在时返回 null */
export function loadDraft(): FlowDraft | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as FlowDraft;
    if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.edges) || !parsed?.meta) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** 写入本地草稿（编辑器每次变更后节流调用） */
export function saveDraft(draft: Omit<FlowDraft, 'savedAt'>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ ...draft, savedAt: new Date().toISOString() }),
    );
  } catch {
    // 超出容量或被禁用时静默失败，不影响编辑
  }
}

/** 清除本地草稿 */
export function clearDraft(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(DRAFT_KEY);
}

export { DEFAULT_API_BASE };
