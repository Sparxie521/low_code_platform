import { describe, expect, it } from 'vitest';

import { DSL_SCHEMA_VERSION } from './index';

describe('dsl-schema 占位包', () => {
  it('导出 DSL 版本号', () => {
    expect(DSL_SCHEMA_VERSION).toBe('v1-draft');
  });

  it('版本号形如 v<数字>，方便以后做兼容判断', () => {
    expect(DSL_SCHEMA_VERSION).toMatch(/^v\d+/);
  });
});
