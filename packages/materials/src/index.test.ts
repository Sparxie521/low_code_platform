import { beforeEach, describe, expect, it } from 'vitest';

import { clearMaterials, getMaterial, listMaterials, registerMaterial } from './index';

const textField = {
  name: 'text',
  kind: 'field' as const,
  title: '单行文本',
};

describe('物料注册中心', () => {
  beforeEach(() => {
    clearMaterials();
  });

  it('注册后能按名字取回', () => {
    registerMaterial(textField);
    expect(getMaterial('text')?.title).toBe('单行文本');
  });

  it('重名注册要报错', () => {
    registerMaterial(textField);
    expect(() => registerMaterial(textField)).toThrowError(/物料重名/);
  });

  it('可以按类型筛选字段物料和节点物料', () => {
    registerMaterial(textField);
    registerMaterial({ name: 'approval', kind: 'node', title: '审批节点' });

    expect(listMaterials('field')).toHaveLength(1);
    expect(listMaterials('node')).toHaveLength(1);
    expect(listMaterials()).toHaveLength(2);
  });
});
