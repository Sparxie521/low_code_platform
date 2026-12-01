import { configureStore } from '@reduxjs/toolkit';
import designerReducer from './designerSlice';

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

/** 保存草稿到 localStorage（外部调用） */
export function saveDraft(fields: unknown[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ fields }));
  } catch {
    // ignore
  }
}

/** 清除草稿 */
export function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
