import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * 设计器状态（第 1 周占位）
 *
 * 第 2 周 B 接手：fieldIds 换成符合 DSL 的字段对象数组，
 * 并补上"拖拽中""容器嵌套""撤销重做"等状态。
 */
export interface DesignerState {
  /** 画布上当前选中的字段 id */
  selectedId: string | null;
  /** 画布上的字段顺序（先只存 id） */
  fieldIds: string[];
}

const initialState: DesignerState = {
  selectedId: null,
  fieldIds: [],
};

const designerSlice = createSlice({
  name: 'designer',
  initialState,
  reducers: {
    select(state, action: PayloadAction<string | null>) {
      state.selectedId = action.payload;
    },
    addField(state, action: PayloadAction<string>) {
      state.fieldIds.push(action.payload);
      state.selectedId = action.payload;
    },
    removeField(state, action: PayloadAction<string>) {
      state.fieldIds = state.fieldIds.filter((id) => id !== action.payload);
      if (state.selectedId === action.payload) {
        state.selectedId = null;
      }
    },
    moveField(state, action: PayloadAction<{ from: number; to: number }>) {
      const { from, to } = action.payload;
      if (from === to || from < 0 || to < 0) return;
      if (from >= state.fieldIds.length || to >= state.fieldIds.length) return;
      const [moved] = state.fieldIds.splice(from, 1);
      if (moved === undefined) return;
      state.fieldIds.splice(to, 0, moved);
    },
    clearFields(state) {
      state.fieldIds = [];
      state.selectedId = null;
    },
  },
});

export const { select, addField, removeField, moveField, clearFields } = designerSlice.actions;

export const designerReducer = designerSlice.reducer;
