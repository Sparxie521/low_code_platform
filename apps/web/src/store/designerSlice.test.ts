import { describe, expect, it } from 'vitest';

import { addField, clearFields, designerReducer, moveField, removeField } from './designerSlice';

const initial = designerReducer(undefined, { type: '@@INIT' });

describe('designerSlice', () => {
  it('初始状态没有字段', () => {
    expect(initial.fieldIds).toEqual([]);
    expect(initial.selectedId).toBeNull();
  });

  it('添加字段后自动选中新字段', () => {
    const state = designerReducer(initial, addField('f1'));
    expect(state.fieldIds).toEqual(['f1']);
    expect(state.selectedId).toBe('f1');
  });

  it('删除字段后清空选中', () => {
    let state = designerReducer(initial, addField('f1'));
    state = designerReducer(state, removeField('f1'));
    expect(state.fieldIds).toEqual([]);
    expect(state.selectedId).toBeNull();
  });

  it('可以调整字段顺序（排序是拖拽的基础）', () => {
    let state = designerReducer(initial, addField('a'));
    state = designerReducer(state, addField('b'));
    state = designerReducer(state, addField('c'));
    state = designerReducer(state, moveField({ from: 2, to: 0 }));
    expect(state.fieldIds).toEqual(['c', 'a', 'b']);
  });

  it('越界的移动是空操作，不能抛错', () => {
    const state = designerReducer(initial, moveField({ from: 0, to: 5 }));
    expect(state.fieldIds).toEqual([]);
  });

  it('清空画布', () => {
    let state = designerReducer(initial, addField('a'));
    state = designerReducer(state, clearFields());
    expect(state).toEqual(initial);
  });
});
