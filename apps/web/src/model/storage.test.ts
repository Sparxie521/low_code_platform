import { describe, expect, it } from 'vitest';

import { clearDraft, loadDraft, saveDraft, type DraftStorage } from './storage';

function createStorage(): DraftStorage & { dump(): string | null } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => map.get('lowcode.form-draft.v1') ?? null,
  };
}

const schema = {
  schemaVersion: 'v1-draft',
  id: 'draft-form',
  name: '未命名表单',
  fields: [{ type: 'text', name: 'text_1', label: '单行文本' }],
};

describe('草稿存取', () => {
  it('存进去能原样读出来（刷新后表单还在）', () => {
    const storage = createStorage();
    saveDraft(schema, storage);

    const loaded = loadDraft(storage);
    expect(loaded?.fields).toHaveLength(1);
    expect(loaded?.fields[0]?.label).toBe('单行文本');
  });

  it('没有草稿时返回 null', () => {
    expect(loadDraft(createStorage())).toBeNull();
  });

  it('坏数据不抛错，当没有草稿处理', () => {
    const storage = createStorage();
    storage.setItem('lowcode.form-draft.v1', '{不是 JSON');
    expect(loadDraft(storage)).toBeNull();

    storage.setItem('lowcode.form-draft.v1', '{"hello":"world"}');
    expect(loadDraft(storage)).toBeNull();
  });

  it('清空后读不到', () => {
    const storage = createStorage();
    saveDraft(schema, storage);
    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
    expect(storage.dump()).toBeNull();
  });
});
