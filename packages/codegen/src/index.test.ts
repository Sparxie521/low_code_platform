import { describe, expect, it } from 'vitest';

import { CODEGEN_TARGETS, generate } from './index';

describe('codegen 占位包', () => {
  it('默认导出目标是 Vite + React 工程', () => {
    expect(CODEGEN_TARGETS).toContain('react-vite');
  });

  it('未实现前调用会明确抛错', () => {
    expect(() => generate({})).toThrowError(/尚未实现/);
  });
});
