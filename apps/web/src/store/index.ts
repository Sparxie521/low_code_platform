import { configureStore } from '@reduxjs/toolkit';

import { designerReducer } from './designerSlice';

/**
 * 设计器状态放 Redux：撤销重做、时间旅行调试都要靠它。
 * 页面级瞬时状态（比如"属性面板是否展开"）以后放 Zustand，别塞这里。
 */
export const store = configureStore({
  reducer: {
    designer: designerReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
