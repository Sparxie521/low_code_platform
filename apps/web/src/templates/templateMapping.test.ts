import { describe, expect, it } from 'vitest';

import { listTemplates, type TemplateStorage } from '../model/templates';
import { materialNodesToSchema, schemaToMaterialNodes } from './templateMapping';

const storage: TemplateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

describe('R17：模板 DSL ↔ 表单设计器字段映射', () => {
  it('请假模板 → MaterialNode：类型映射、computed、必填联动规则', () => {
    const leave = listTemplates(storage).find((item) => item.id === 'template-leave')!;
    const nodes = schemaToMaterialNodes(leave.schema);
    const byName = new Map(nodes.map((node) => [node.name, node]));

    expect(byName.get('leaveType')?.type).toBe('select');
    expect(byName.get('leaveType')?.props.options).toHaveLength(3);
    expect(byName.get('startDate')?.type).toBe('date');
    expect(byName.get('days')?.computed).toContain('dateDiff');
    expect(byName.get('days')?.props.readOnly).toBe(true);
    expect(byName.get('handover')?.type).toBe('input');
    expect(byName.get('handover')?.rules).toEqual([
      { triggerField: 'days', operator: '>', value: 3, action: 'required' },
    ]);
    // 每个节点 id 唯一
    expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
  });

  it('报销模板规则：amount >= 5000 时 bigAmountNote 必填', () => {
    const expense = listTemplates(storage).find((item) => item.id === 'template-expense')!;
    const nodes = schemaToMaterialNodes(expense.schema);
    const target = nodes.find((node) => node.name === 'bigAmountNote');
    expect(target?.rules).toEqual([
      { triggerField: 'amount', operator: '>=', value: 5000, action: 'required' },
    ]);
  });

  it('MaterialNode → FormSchema：字段/必填/computed 与联动规则可逆', () => {
    const leave = listTemplates(storage).find((item) => item.id === 'template-leave')!;
    const schema = materialNodesToSchema(schemaToMaterialNodes(leave.schema));

    expect(schema.schemaVersion).toBeTruthy();
    expect(schema.fields.length).toBe(leave.schema.fields.length);
    expect(schema.fields.find((f) => f.name === 'leaveType')?.required).toBe(true);
    expect(schema.fields.find((f) => f.name === 'days')?.computed).toContain('dateDiff');
    expect(schema.rules).toEqual([{ when: 'days > 3', target: 'handover', effect: 'require' }]);
  });

  it('嵌套 group 的子字段会展开进模板 schema', () => {
    const nodes = [
      {
        id: 'group1',
        type: 'group',
        name: 'group1',
        label: '基本信息',
        props: {},
        children: [
          { id: 'input1', type: 'input', name: 'title', label: '标题', props: {}, required: true },
        ],
      },
    ];
    const schema = materialNodesToSchema(nodes);
    expect(schema.fields.map((f) => f.name)).toEqual(['group1', 'title']);
    expect(schema.fields.find((f) => f.name === 'title')?.type).toBe('text');
  });

  it('show / hide / readonly 规则也能往返', () => {
    const nodes = [
      { id: 'x', type: 'number', name: 'x', label: 'X', props: {} },
      {
        id: 'y',
        type: 'input',
        name: 'y',
        label: 'Y',
        props: {},
        rules: [
          { triggerField: 'x', operator: '>', value: 10, action: 'show' },
          { triggerField: 'x', operator: '==', value: 'a', action: 'hide' },
          { triggerField: 'x', operator: '<', value: 5, action: 'readonly' },
        ],
      },
    ];
    const schema = materialNodesToSchema(nodes as never);
    expect(schema.rules).toEqual([
      { when: 'x > 10', target: 'y', effect: 'show' },
      { when: 'x == "a"', target: 'y', effect: 'hide' },
      { when: 'x < 5', target: 'y', effect: 'readonly' },
    ]);
    const back = schemaToMaterialNodes(schema);
    expect(back.find((node) => node.name === 'y')?.rules).toEqual([
      { triggerField: 'x', operator: '>', value: 10, action: 'show' },
      { triggerField: 'x', operator: '==', value: 'a', action: 'hide' },
      { triggerField: 'x', operator: '<', value: 5, action: 'readonly' },
    ]);
  });
});
