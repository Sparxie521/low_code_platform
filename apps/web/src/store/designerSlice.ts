import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { FormRule } from '@lowcode/dsl-schema';

import type { DesignerField } from '../model/dsl';

/**
 * 设计器状态。
 *
 * 注意：联动规则（rules）也放在这里。之前只存字段，导致
 * "画布 -> DSL" 时规则被丢掉，预览里联动永远不生效（第 4 周踩过）。
 */
export interface DesignerState {
  /** 画布上的字段，顺序 = 渲染顺序 */
  fields: DesignerField[];
  /** 字段联动规则，随 DSL 一起保存 */
  rules: FormRule[];
  /** 画布上当前选中的字段 id */
  selectedId: string | null;
}

const initialState: DesignerState = {
  fields: [],
  rules: [],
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
    /** 从本地草稿 / 示例恢复整张画布（字段 + 规则） */
    replaceFields(state, action: PayloadAction<{ fields: DesignerField[]; rules?: FormRule[] }>) {
      state.fields = action.payload.fields;
      state.rules = action.payload.rules ?? [];
      state.selectedId = null;
    },
    clearFields(state) {
      state.fields = [];
      state.rules = [];
      state.selectedId = null;
    },
  },
});

export const { select, addField, removeField, moveField, updateField, replaceFields, clearFields } =
  designerSlice.actions;

export const designerReducer = designerSlice.reducer;
