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

/** 保存草稿到 localStorage（兼容旧逻辑） */
export function saveDraft(fields: unknown[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ fields }));
  } catch {
    // ignore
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

/** 保存草稿到 IndexedDB + localStorage 双写 */
export async function saveDraftFull(fields: unknown[], synced = false) {
  saveDraft(fields);
  await saveDraftToIDB(fields, synced);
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
