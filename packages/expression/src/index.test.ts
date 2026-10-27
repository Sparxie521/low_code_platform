import { describe, expect, it } from 'vitest';

import { EXPRESSION_FUNCTIONS, evaluate } from './index';

describe('expression 占位包', () => {
  it('内置函数清单是稳定的白名单', () => {
    expect(EXPRESSION_FUNCTIONS).toContain('dateDiff');
    expect(EXPRESSION_FUNCTIONS).toHaveLength(4);
  });

  it('未实现前调用会明确抛错，而不是静默返回 undefined', () => {
    expect(() => evaluate('days > 7')).toThrowError(/尚未实现/);
  });
});
