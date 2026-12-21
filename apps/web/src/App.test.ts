import { describe, expect, it } from 'vitest';
import { toFlowFields } from './App';
import type { MaterialNode } from '@lowcode/form-designer/types/designer';

describe('flow designer field bridge', () => {
  it('accepts a saved DSL field without optional props', () => {
    const oldField = { id: 'days', name: 'days', label: '借用天数', type: 'number' };
    expect(toFlowFields([oldField as MaterialNode])).toEqual([
      { name: 'days', label: '借用天数', type: 'number', required: false },
    ]);
  });
});
