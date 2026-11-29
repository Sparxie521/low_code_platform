import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { FormRule } from '@lowcode/dsl-schema';

import type { DesignerField } from '../model/dsl';

/** 撤销栈里存的是"整张画布"的快照；字段很小，直接深拷贝最省心 */
export interface DesignerSnapshot {
  fields: DesignerField[];
  rules: FormRule[];
}

/** 撤销/重做最多保留 30 步（会上要求） */
const HISTORY_LIMIT = 30;

export interface DesignerState {
  fields: DesignerField[];
  rules: FormRule[];
  selectedId: string | null;
  past: DesignerSnapshot[];
  future: DesignerSnapshot[];
}

const initialState: DesignerState = {
  fields: [],
  rules: [],
  selectedId: null,
  past: [],
  future: [],
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function snapshot(state: DesignerState): DesignerSnapshot {
  return { fields: clone(state.fields), rules: clone(state.rules) };
}

/** 改动前先记一步；新操作会清空"重做"分支 */
function record(state: DesignerState): void {
  state.past.push(snapshot(state));
  if (state.past.length > HISTORY_LIMIT) state.past.shift();
  state.future = [];
}

function applySnapshot(state: DesignerState, snap: DesignerSnapshot): void {
  state.fields = clone(snap.fields);
  state.rules = clone(snap.rules);
  state.selectedId = null;
}

const designerSlice = createSlice({
  name: 'designer',
  initialState,
  reducers: {
    /** 选中不产生历史，否则撤销会先撤掉一次点击 */
    select(state, action: PayloadAction<string | null>) {
      state.selectedId = action.payload;
    },
    addField(state, action: PayloadAction<DesignerField>) {
      record(state);
      state.fields.push(action.payload);
      state.selectedId = action.payload.id;
    },
    /** 拖拽/点击插入到指定位置 */
    insertField(state, action: PayloadAction<{ field: DesignerField; index: number }>) {
      record(state);
      const { field, index } = action.payload;
      const safeIndex = Math.max(0, Math.min(index, state.fields.length));
      state.fields.splice(safeIndex, 0, field);
      state.selectedId = field.id;
    },
    removeField(state, action: PayloadAction<string>) {
      record(state);
      state.fields = state.fields.filter((field) => field.id !== action.payload);
      if (state.selectedId === action.payload) {
        state.selectedId = null;
      }
    },
    moveField(state, action: PayloadAction<{ from: number; to: number }>) {
      const { from, to } = action.payload;
      if (from === to || from < 0 || to < 0) return;
      if (from >= state.fields.length || to >= state.fields.length) return;
      record(state);
      const [moved] = state.fields.splice(from, 1);
      if (moved === undefined) return;
      state.fields.splice(to, 0, moved);
    },
    updateField(state, action: PayloadAction<{ id: string; patch: Partial<DesignerField> }>) {
      const target = state.fields.find((field) => field.id === action.payload.id);
      if (!target) return;
      record(state);
      Object.assign(target, action.payload.patch);
    },
    /** 从本地草稿 / 示例恢复整张画布（字段 + 规则） */
    replaceFields(state, action: PayloadAction<{ fields: DesignerField[]; rules?: FormRule[] }>) {
      record(state);
      state.fields = action.payload.fields;
      state.rules = action.payload.rules ?? [];
      state.selectedId = null;
    },
    clearFields(state) {
      record(state);
      state.fields = [];
      state.rules = [];
      state.selectedId = null;
    },
    undo(state) {
      const previous = state.past.pop();
      if (!previous) return;
      state.future.push(snapshot(state));
      applySnapshot(state, previous);
    },
    redo(state) {
      const next = state.future.pop();
      if (!next) return;
      state.past.push(snapshot(state));
      applySnapshot(state, next);
    },
  },
});

export const {
  select,
  addField,
  insertField,
  removeField,
  moveField,
  updateField,
  replaceFields,
  clearFields,
  undo,
  redo,
} = designerSlice.actions;

export const designerReducer = designerSlice.reducer;
