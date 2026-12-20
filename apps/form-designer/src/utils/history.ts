import type { DesignerState, MaterialNode } from '../types/designer';

// 快照上限 = 100 步可撤销 + 1 个当前状态（初始状态占一格）
export const MAX_HISTORY = 101;
const MERGE_THRESHOLD = 1000; // ms
const MERGE_WINDOW = 500; // ms — 用于未来扩展更细粒度的合并策略
void MERGE_WINDOW;

let lastPushTime = 0;
let lastPushKey: string | null = null;

/**
 * Push a snapshot into history with command-merge support.
 * - Same property edited within MERGE_WINDOW (500ms) → merge into previous entry
 * - Same property edited within MERGE_THRESHOLD (1000ms) → merge
 * - Same property edited after MERGE_THRESHOLD (1001ms+) → new entry
 * - Different property → always new entry
 * - Blur / cross-save → always new entry (handled by caller resetting lastPushKey)
 */
export function pushHistory(state: DesignerState, mergeKey?: string) {
  const now = Date.now();
  const elapsed = now - lastPushTime;
  const sameKey = mergeKey && mergeKey === lastPushKey;

  // Should merge: same property, within threshold
  if (sameKey && elapsed <= MERGE_THRESHOLD && state.historyIndex > 0) {
    // Replace current entry instead of pushing new one
    state.history[state.historyIndex] = JSON.parse(JSON.stringify(state.fields)) as MaterialNode[];
    lastPushTime = now;
    return;
  }

  // Should split: same property but exceeded threshold, or different property
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(JSON.parse(JSON.stringify(state.fields)) as MaterialNode[]);

  // Trim to MAX_HISTORY
  if (state.history.length > MAX_HISTORY) {
    state.history.shift();
  }

  state.historyIndex = state.history.length - 1;
  lastPushTime = now;
  lastPushKey = mergeKey ?? null;
}

/** Reset merge tracking (call on blur, save, or explicit boundary) */
export function resetMergeKey() {
  lastPushKey = null;
  lastPushTime = 0;
}

/** Check if two snapshots are structurally equal */
export function isSameSnapshot(a: MaterialNode[], b: MaterialNode[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
