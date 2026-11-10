import { describe, expect, it } from 'vitest';

import { createRuntimeForm } from './index';

describe('renderer 占位包', () => {
  it('未实现前调用会明确抛错，而不是悄悄返回空表单', () => {
    expect(() => createRuntimeForm('form-1')).toThrowError(/尚未实现/);
  });
});
