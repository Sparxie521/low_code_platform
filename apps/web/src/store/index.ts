import { configureStore } from '@reduxjs/toolkit';

import { formDetails, fromFormSchema } from '../model/dsl';
import { loadDraft } from '../model/storage';
import { designerReducer } from './designerSlice';

/**
 * 设计器状态放 Redux：撤销重做、时间旅行调试都要靠它。
 * 页面级瞬时状态（比如"属性面板是否展开"）以后放 Zustand，别塞这里。
 *
 * 草稿在 store 创建时同步读出来当初始状态，避免"先渲染空表单、再覆盖掉草稿"。
 */
const draft = loadDraft();

export const store = configureStore({
  reducer: {
    designer: designerReducer,
  },
  preloadedState: draft
    ? {
        designer: {
          fields: fromFormSchema(draft),
          rules: draft.rules ?? [],
          details: formDetails(draft),
          selectedId: null,
          past: [],
          future: [],
        },
      }
    : undefined,
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
