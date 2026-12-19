import type { FormSchema } from '@lowcode/dsl-schema';

import { isFormSchema } from './dsl';

/**
 * 第 2 周的草稿先存浏览器本地：刷新页面表单还在，演示链路就能跑通。
 * 第 3 周 D 的 /api/forms 上线后，把这两个函数换成 fetch 即可，调用方不用改。
 */
const STORAGE_KEY = 'lowcode.form-draft.v1';

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function saveDraft(schema: FormSchema, storage?: DraftStorage): boolean {
  try {
    (storage ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(schema));
    return true;
  } catch {
    return false;
  }
}

export function loadDraft(storage?: DraftStorage): FormSchema | null {
  try {
    const raw = (storage ?? localStorage).getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isFormSchema(parsed) ? parsed : null;
  } catch {
    // 存的是坏数据就当没有草稿，别让页面白屏
    return null;
  }
}

export function clearDraft(storage: DraftStorage = localStorage): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // 本地存储不可用时忽略，页面仍可继续操作（仅存内存）
  }
}
