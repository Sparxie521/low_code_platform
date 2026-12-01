import type { DesignerState, MaterialNode } from '../types/designer';

export const MAX_HISTORY = 30;

export const pushHistory = (state: DesignerState) => {
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(JSON.parse(JSON.stringify(state.fields)) as MaterialNode[]);
  if (state.history.length > MAX_HISTORY) {
    state.history.shift();
  }
  state.historyIndex = state.history.length - 1;
};
