import { describe, expect, it } from 'vitest';

import type { DesignerField } from '../model/dsl';
import {
  addField,
  clearFields,
  designerReducer,
  moveField,
  removeField,
  replaceFields,
  select,
  updateField,
} from './designerSlice';

const initial = designerReducer(undefined, { type: '@@INIT' });

function field(id: string, type = 'text'): DesignerField {
  return { id, type, name: `${type}_${id}`, label: `字段${id}` };
}

describe('designerSlice', () => {
  it('初始状态没有字段', () => {
    expect(initial.fields).toEqual([]);
    expect(initial.selectedId).toBeNull();
  });

  it('添加字段后自动选中新字段', () => {
    const state = designerReducer(initial, addField(field('a')));
    expect(state.fields).toHaveLength(1);
    expect(state.selectedId).toBe('a');
  });

  it('删除字段后清空选中', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, removeField('a'));
    expect(state.fields).toEqual([]);
    expect(state.selectedId).toBeNull();
  });

  it('可以调整字段顺序（排序是拖拽的基础）', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, addField(field('b')));
    state = designerReducer(state, addField(field('c')));
    state = designerReducer(state, moveField({ from: 2, to: 0 }));
    expect(state.fields.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('越界的移动是空操作，不能抛错', () => {
    const state = designerReducer(initial, moveField({ from: 0, to: 5 }));
    expect(state.fields).toEqual([]);
  });

  it('可以改字段属性（属性面板 / 联动配置都要用）', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(
      state,
      updateField({ id: 'a', patch: { label: '借用事由', required: true } }),
    );
    expect(state.fields[0]?.label).toBe('借用事由');
    expect(state.fields[0]?.required).toBe(true);
  });

  it('选中与从草稿恢复', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, select('a'));
    expect(state.selectedId).toBe('a');

    state = designerReducer(
      state,
      replaceFields({
        fields: [field('x'), field('y')],
        rules: [{ when: 'days > 7', target: 'reason', effect: 'require' }],
      }),
    );
    expect(state.fields.map((item) => item.id)).toEqual(['x', 'y']);
    expect(state.rules).toHaveLength(1);
    expect(state.selectedId).toBeNull();
  });

  it('不带规则恢复时，规则清空（避免旧草稿的规则串到新表单）', () => {
    let state = designerReducer(
      initial,
      replaceFields({
        fields: [field('x')],
        rules: [{ when: 'a > 1', target: 'x', effect: 'hide' }],
      }),
    );
    state = designerReducer(state, replaceFields({ fields: [field('y')] }));
    expect(state.rules).toEqual([]);
  });

  it('清空画布', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, clearFields());
    expect(state).toEqual(initial);
  });
});
