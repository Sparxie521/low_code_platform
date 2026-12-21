import { configureStore } from '@reduxjs/toolkit';
import designerReducer from './designerSlice';
import { withDefaultMaterialProps } from '../utils/tree';
import {
  saveDraftToIDB,
  loadDraftFromIDB,
  clearDraftFromIDB,
  addPendingSync,
  getPendingSyncs,
  clearPendingSyncs,
  type DraftMeta,
  type PendingSyncRecord,
} from '../utils/indexeddb';

/** localStorage 草稿恢复键名 */
const STORAGE_KEY = 'form_designer_draft_v1';

/** 从 localStorage 读取草稿（fields + 当前表单 id / revision），读不到或损坏则用空 */
function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.fields)) {
      const fields = withDefaultMaterialProps(parsed.fields);
      return {
        designer: {
          fields,
          selectedId: null,
          history: [fields],
          historyIndex: 0,
          clipboard: null,
          lastValidFields: fields,
          dslText: '',
          dslError: null,
          isOffline: false,
          lastSyncTime: null,
          pendingSync: false,
          revision: typeof parsed.revision === 'number' ? parsed.revision : null,
          formId: typeof parsed.formId === 'number' ? parsed.formId : null,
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

/** 保存草稿到 localStorage（兼容旧逻辑，并保留表单 id / revision / 名称），返回是否写入成功 */
export function saveDraft(fields: unknown[], meta: DraftMeta = {}): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ fields, ...meta }));
    return true;
  } catch {
    return false;
  }
}

/** 同步读取当前草稿的表单元信息（用于恢复表单名称与身份上下文）。 */
export function loadDraftMeta(): DraftMeta | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      formId: typeof parsed.formId === 'number' ? parsed.formId : null,
      revision: typeof parsed.revision === 'number' ? parsed.revision : null,
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
    };
  } catch {
    return null;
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
  meta: DraftMeta = {},
): Promise<{ localOk: boolean; idbOk: boolean }> {
  const localOk = saveDraft(fields, meta);
  let idbOk = true;
  try {
    await saveDraftToIDB(fields, synced, meta);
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
        return {
          id: 'current',
          fields: parsed.fields,
          timestamp: Date.now(),
          synced: false,
          formId: typeof parsed.formId === 'number' ? parsed.formId : null,
          revision: typeof parsed.revision === 'number' ? parsed.revision : null,
          name: typeof parsed.name === 'string' ? parsed.name : undefined,
          description: typeof parsed.description === 'string' ? parsed.description : undefined,
        };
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
export async function queueOfflineSync(record: Omit<PendingSyncRecord, 'id' | 'localSeq'>) {
  await addPendingSync(record);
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
