import type { FlowDSL, FlowDSLNode, FlowDSLEdge } from '../flow-designer/dsl';
import type { FormTemplate } from '../model/templates';

export function createTemplateFlow(template: FormTemplate, id: string, name: string): FlowDSL {
  const nodes: FlowDSLNode[] = [
    { id: 'start', type: 'start', name: '开始' },
    { id: 'end', type: 'end', name: '结束' },
  ];
  const edges: FlowDSLEdge[] = [];
  if (template.workflow) {
    const rule = {
      leave: { condition: 'days > 3', name: '长假审批', assignees: ['u-2001'] },
      expense: {
        condition: 'amount >= 5000',
        name: '大额报销会签',
        assignees: ['u-1001', 'u-2001'],
      },
      equipment: { condition: 'days > 7', name: '设备借用会签', assignees: ['u-1001', 'u-2001'] },
    }[template.workflow];
    const assignees = rule.assignees.map((value) => ({ source: 'user' as const, value }));
    nodes.push({
      id: 'branch',
      type: 'exclusiveGateway',
      name: '业务条件',
      gatewayType: 'exclusive',
    });
    nodes.push(
      template.workflow === 'leave'
        ? {
            id: 'approval',
            type: 'userTask',
            name: rule.name,
            assignee: assignees[0],
            assignees: rule.assignees,
          }
        : {
            id: 'approval',
            type: 'countersign',
            name: rule.name,
            assignees: rule.assignees,
            countersign: { assignees, policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' } },
          },
    );
    if (template.workflow === 'leave') {
      edges.push({ from: 'start', to: 'branch' });
    } else {
      nodes.push({
        id: 'review',
        type: 'userTask',
        name: '初审',
        assignee: { source: 'user', value: 'u-1001' },
        assignees: ['u-1001'],
      });
      edges.push({ from: 'start', to: 'review' }, { from: 'review', to: 'branch' });
    }
    edges.push(
      { from: 'branch', to: 'approval', condition: rule.condition },
      { from: 'branch', to: 'end', default: true },
      { from: 'approval', to: 'end' },
    );
  } else {
    nodes.push({
      id: 'approval',
      type: 'userTask',
      name: '审批',
      assignee: { source: 'user', value: 'u-1001' },
      assignees: ['u-1001'],
    });
    edges.push({ from: 'start', to: 'approval' }, { from: 'approval', to: 'end' });
  }
  return { id, name, version: 1, nodes, edges };
}
