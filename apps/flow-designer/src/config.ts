/**
 * 运行时配置：支持从 URL query 或 localStorage 读取，用于 iframe 嵌入主应用时
 * 动态传入表单字段列表和后端 API 地址，避免硬编码。
 *
 * 主应用 iframe src 示例：
 *   http://localhost:5174?api=http://10.101.181.132:3000&fields=%5B%7B%22name%22%3A%22days%22%2C%22label%22%3A%22%E5%A4%A9%E6%95%B0%22%7D%5D
 */

import { FORM_FIELDS as DEFAULT_FORM_FIELDS, type FormField } from './data/orgMock';
import type { FlowCanvasEdge, FlowCanvasNode, FlowMeta } from './dsl';

const API_BASE_KEY = 'flow-designer-api-base';
const FIELDS_KEY = 'flow-designer-fields';
const DEFAULT_API_BASE = 'http://localhost:3000';

function readQueryParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get(key);
  return raw?.trim() ? raw : null;
}

function readJSONQuery<T>(key: string): T | null {
  const raw = readQueryParam(key);
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as T;
  } catch {
    return null;
  }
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
 * 读取表单字段列表，优先级：URL ?fields= → localStorage → orgMock 默认。
 */
export function getFormFields(): FormField[] {
  const fromQuery = readJSONQuery<FormField[]>('fields');
  if (Array.isArray(fromQuery) && fromQuery.length > 0) return fromQuery;

  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem(FIELDS_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as FormField[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {
        // 忽略损坏的缓存
      }
    }
  }

  return DEFAULT_FORM_FIELDS;
}

/** mount 时把 URL 参数写入 localStorage，后续刷新或独立打开也能用上。 */
export function persistRuntimeConfig(): void {
  const api = readQueryParam('api');
  if (api && typeof localStorage !== 'undefined') {
    localStorage.setItem(API_BASE_KEY, stripTrailingSlash(api));
  }

  const fields = readJSONQuery<FormField[]>('fields');
  if (fields && fields.length > 0 && typeof localStorage !== 'undefined') {
    localStorage.setItem(FIELDS_KEY, JSON.stringify(fields));
  }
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
  savedAt: string;
}

const DRAFT_KEY = 'flow-designer-draft';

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
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedAt: new Date().toISOString() }));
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
