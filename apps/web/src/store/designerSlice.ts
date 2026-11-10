import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { DesignerField } from '../model/dsl';

/**
 * 设计器状态。
 *
 * 第 2 周：把 fieldIds 换成真正的字段对象（符合 DSL 的字段 + 本地 id）。
 * 第 3 周 B 接手：加"拖拽中""容器嵌套""撤销重做"。
 */
export interface DesignerState {
  /** 画布上的字段，顺序 = 渲染顺序 */
  fields: DesignerField[];
  /** 画布上当前选中的字段 id */
  selectedId: string | null;
}

const initialState: DesignerState = {
  fields: [],
  selectedId: null,
};

const designerSlice = createSlice({
  name: 'designer',
  initialState,
  reducers: {
    select(state, action: PayloadAction<string | null>) {
      state.selectedId = action.payload;
    },
    addField(state, action: PayloadAction<DesignerField>) {
      state.fields.push(action.payload);
      state.selectedId = action.payload.id;
    },
    removeField(state, action: PayloadAction<string>) {
      state.fields = state.fields.filter((field) => field.id !== action.payload);
      if (state.selectedId === action.payload) {
        state.selectedId = null;
      }
    },
    moveField(state, action: PayloadAction<{ from: number; to: number }>) {
      const { from, to } = action.payload;
      if (from === to || from < 0 || to < 0) return;
      if (from >= state.fields.length || to >= state.fields.length) return;
      const [moved] = state.fields.splice(from, 1);
      if (moved === undefined) return;
      state.fields.splice(to, 0, moved);
    },
    updateField(state, action: PayloadAction<{ id: string; patch: Partial<DesignerField> }>) {
      const target = state.fields.find((field) => field.id === action.payload.id);
      if (target) {
        Object.assign(target, action.payload.patch);
      }
    },
    /** 从本地草稿恢复整张画布 */
    replaceFields(state, action: PayloadAction<DesignerField[]>) {
      state.fields = action.payload;
      state.selectedId = null;
    },
    clearFields(state) {
      state.fields = [];
      state.selectedId = null;
    },
  },
});

export const { select, addField, removeField, moveField, updateField, replaceFields, clearFields } =
  designerSlice.actions;

export const designerReducer = designerSlice.reducer;
