import { describe, expect, it } from 'vitest';

import type { DesignerField } from '../model/dsl';
import {
  addField,
  clearFields,
  designerReducer,
  insertField,
  moveField,
  redo,
  removeField,
  replaceFields,
  select,
  undo,
  updateField,
} from './designerSlice';

const initial = designerReducer(undefined, { type: '@@INIT' });

function field(id: string, type = 'text'): DesignerField {
  return { id, type, name: `${type}_${id}`, label: `字段${id}` };
}

describe('designerSlice', () => {
  it('初始状态没有字段，历史为空', () => {
    expect(initial.fields).toEqual([]);
    expect(initial.selectedId).toBeNull();
    expect(initial.past).toEqual([]);
    expect(initial.future).toEqual([]);
  });

  it('添加字段后自动选中新字段', () => {
    const state = designerReducer(initial, addField(field('a')));
    expect(state.fields).toHaveLength(1);
    expect(state.selectedId).toBe('a');
  });

  it('可以插入到指定位置', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, addField(field('b')));
    state = designerReducer(state, insertField({ field: field('c'), index: 1 }));
    expect(state.fields.map((item) => item.id)).toEqual(['a', 'c', 'b']);
    expect(state.selectedId).toBe('c');
  });

  it('插入越界会自动收敛到首/尾', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, insertField({ field: field('b'), index: 99 }));
    expect(state.fields.map((item) => item.id)).toEqual(['a', 'b']);
    state = designerReducer(state, insertField({ field: field('c'), index: -5 }));
    expect(state.fields.map((item) => item.id)).toEqual(['c', 'a', 'b']);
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

  it('可以改字段属性（属性面板用）', () => {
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
    expect(state.fields).toEqual([]);
    expect(state.rules).toEqual([]);
    expect(state.selectedId).toBeNull();
  });
});

describe('撤销 / 重做', () => {
  it('撤销回退一次操作，重做恢复', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, addField(field('b')));
    expect(state.fields).toHaveLength(2);

    state = designerReducer(state, undo());
    expect(state.fields.map((item) => item.id)).toEqual(['a']);
    expect(state.future).toHaveLength(1);

    state = designerReducer(state, redo());
    expect(state.fields.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('撤销到空历史时是空操作', () => {
    const state = designerReducer(initial, undo());
    expect(state.fields).toEqual([]);
    expect(state.past).toEqual([]);
  });

  it('撤销后执行新操作，会清空重做分支', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, undo());
    expect(state.future).toHaveLength(1);

    state = designerReducer(state, addField(field('b')));
    expect(state.future).toEqual([]);
    expect(state.fields.map((item) => item.id)).toEqual(['b']);
  });

  it('撤销也能覆盖属性修改和删除', () => {
    let state = designerReducer(initial, addField(field('a')));
    state = designerReducer(state, updateField({ id: 'a', patch: { label: '改名' } }));
    state = designerReducer(state, removeField('a'));
    expect(state.fields).toEqual([]);

    state = designerReducer(state, undo());
    expect(state.fields[0]?.label).toBe('改名');

    state = designerReducer(state, undo());
    expect(state.fields[0]?.label).toBe('字段a');
  });

  it('历史最多保留 30 步', () => {
    let state = initial;
    for (let index = 0; index < 35; index += 1) {
      state = designerReducer(state, addField(field(`f${index}`)));
    }
    expect(state.past).toHaveLength(30);

    for (let index = 0; index < 30; index += 1) {
      state = designerReducer(state, undo());
    }
    expect(state.fields).toHaveLength(5);
    expect(state.past).toHaveLength(0);
  });
});
