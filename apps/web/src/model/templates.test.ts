import { describe, expect, it } from 'vitest';

import {
  BUILTIN_TEMPLATES,
  deleteTemplate,
  duplicateTemplate,
  getTemplate,
  listTemplates,
  renameTemplate,
  saveTemplate,
  type TemplateStorage,
} from './templates';

function fakeStorage(): TemplateStorage & { dump(): Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
}

describe('模板库：内置模板', () => {
  it('内置三个模板：请假 / 费用报销 / 设备借用', () => {
    const storage = fakeStorage();
    const names = listTemplates(storage).map((item) => item.name);
    expect(names).toEqual(['请假申请', '费用报销', '设备借用']);
    expect(BUILTIN_TEMPLATES.every((item) => item.builtin)).toBe(true);
  });

  it('请假模板有联动规则：超过 3 天要求填工作交接人', () => {
    const leave = getTemplate('template-leave', fakeStorage())!;
    expect(leave.schema.rules?.[0]).toMatchObject({
      when: 'days > 3',
      target: 'handover',
      effect: 'require',
    });
  });

  it('报销模板有金额分支：≥ 5000 元要求填大额说明', () => {
    const expense = getTemplate('template-expense', fakeStorage())!;
    expect(expense.schema.rules?.[0]).toMatchObject({
      when: 'amount >= 5000',
      target: 'bigAmountNote',
      effect: 'require',
    });
  });
});

describe('模板库：自定义模板', () => {
  it('复制内置模板得到新的自定义模板，不影响内置', () => {
    const storage = fakeStorage();
    const copy = duplicateTemplate('template-leave', '我的请假单', storage)!;

    expect(copy.id).not.toBe('template-leave');
    expect(copy.name).toBe('我的请假单');
    expect(copy.schema.id).toBe(copy.id);
    expect(copy.builtin).toBeUndefined();
    expect(copy.schema.fields.length).toBe(
      getTemplate('template-leave', storage)!.schema.fields.length,
    );

    const all = listTemplates(storage);
    expect(all).toHaveLength(4);
    expect(all[0]!.id).toBe(copy.id); // 自定义排在最前
  });

  it('可以改名称和说明', () => {
    const storage = fakeStorage();
    const copy = duplicateTemplate('template-expense', undefined, storage)!;
    const renamed = renameTemplate(
      copy.id,
      { name: '报销（研发部）', description: '研发部专用' },
      storage,
    )!;
    expect(renamed.name).toBe('报销（研发部）');
    expect(renamed.description).toBe('研发部专用');
    expect(getTemplate(copy.id, storage)!.name).toBe('报销（研发部）');
  });

  it('内置模板不能被改名或删除', () => {
    const storage = fakeStorage();
    expect(renameTemplate('template-leave', { name: '改名' }, storage)).toBeUndefined();
    expect(deleteTemplate('template-leave', storage)).toBe(false);
    expect(getTemplate('template-leave', storage)!.name).toBe('请假申请');
  });

  it('保存当前画布为模板，并能再次改名（更新）', () => {
    const storage = fakeStorage();
    const current = {
      ...BUILTIN_TEMPLATES[2]!.schema,
      id: 'canvas',
      name: '当前画布',
    };
    const created = saveTemplate(
      { name: '新版设备借用', description: '来自画布', schema: current },
      undefined,
      storage,
    );
    expect(created.builtin).toBeUndefined();
    expect(listTemplates(storage)[0]!.name).toBe('新版设备借用');

    const updated = saveTemplate(
      { name: '新版设备借用 v2', description: '改过说明', schema: current },
      created.id,
      storage,
    );
    expect(updated.id).toBe(created.id);
    expect(getTemplate(created.id, storage)!.name).toBe('新版设备借用 v2');
    expect(listTemplates(storage).filter((item) => item.id === created.id)).toHaveLength(1);
  });

  it('删除自定义模板后内置模板还在', () => {
    const storage = fakeStorage();
    const copy = duplicateTemplate('template-expense', undefined, storage)!;
    expect(deleteTemplate(copy.id, storage)).toBe(true);
    expect(getTemplate(copy.id, storage)).toBeUndefined();
    expect(listTemplates(storage)).toHaveLength(3);
  });

  it('存储损坏时退回只有内置模板，不抛错', () => {
    const storage = fakeStorage();
    storage.setItem('lowcode_templates_v1', '{ broken json');
    expect(listTemplates(storage).map((item) => item.id)).toEqual(
      BUILTIN_TEMPLATES.map((item) => item.id),
    );
  });
});
