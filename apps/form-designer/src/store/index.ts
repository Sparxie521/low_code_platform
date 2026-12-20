import { configureStore } from '@reduxjs/toolkit';
import designerReducer from './designerSlice';
import {
  saveDraftToIDB,
  loadDraftFromIDB,
  clearDraftFromIDB,
  addPendingSync,
  getPendingSyncs,
  clearPendingSyncs,
} from '../utils/indexeddb';

/** localStorage 草稿恢复键名 */
const STORAGE_KEY = 'form_designer_draft_v1';

/** 从 localStorage 读取草稿（仅恢复 fields），读不到或损坏则用空 */
function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.fields)) {
      return {
        designer: {
          fields: parsed.fields,
          selectedId: null,
          history: [parsed.fields],
          historyIndex: 0,
          clipboard: null,
          lastValidFields: parsed.fields,
          dslText: '',
          dslError: null,
          isOffline: false,
          lastSyncTime: null,
          pendingSync: false,
          revision: null,
          formId: null,
        },
      };
    }
  } catch {
    // ignore
  }
  return undefined;
}

const preloadedState = loadDraft();

export const store = configureStore({
  reducer: { designer: designerReducer },
  preloadedState,
});

/** 保存草稿到 localStorage（兼容旧逻辑），返回是否写入成功 */
export function saveDraft(fields: unknown[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ fields }));
    return true;
  } catch {
    return false;
  }
}

/** 清除 localStorage 草稿 */
export function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * 保存草稿到 IndexedDB + localStorage 双写。
 * 返回两条存储链路各自是否成功，供 UI 判断是否只能「仅存内存」。
 * 这里吞掉异常，避免 QuotaExceededError 变成未捕获错误。
 */
export async function saveDraftFull(
  fields: unknown[],
  synced = false,
): Promise<{ localOk: boolean; idbOk: boolean }> {
  const localOk = saveDraft(fields);
  let idbOk = true;
  try {
    await saveDraftToIDB(fields, synced);
  } catch {
    idbOk = false;
  }
  return { localOk, idbOk };
}

/** 从 IndexedDB 加载草稿（优先于 localStorage） */
export async function loadDraftFull() {
  const idbDraft = await loadDraftFromIDB();
  if (idbDraft && Array.isArray(idbDraft.fields)) {
    return idbDraft;
  }
  // fallback to localStorage
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.fields)) {
        return { id: 'current', fields: parsed.fields, timestamp: Date.now(), synced: false };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/** 清除所有草稿 */
export async function clearDraftFull() {
  clearDraft();
  await clearDraftFromIDB();
}

/** 离线时添加待同步记录（clientMutationId 复用，保证补传幂等） */
export async function queueOfflineSync(fields: unknown[], clientMutationId: string) {
  await addPendingSync(fields, clientMutationId);
}

/** 获取待同步记录 */
export async function getOfflinePending() {
  return getPendingSyncs();
}

/** 清除已同步的离线记录 */
export async function clearOfflinePending(ids: number[]) {
  await clearPendingSyncs(ids);
}

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
