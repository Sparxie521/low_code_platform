import type { FlowDSL } from './flow-types';

/** 演示用流程：设备借用（导师审批 → 天数 > 7 走三人会签 → 结束） */
export const DEMO_FLOW: FlowDSL = {
  id: 'flow-device-borrow',
  version: 1,
  name: '设备借用审批',
  nodes: [
    { id: 'start', type: 'start', name: '开始' },
    {
      id: 'tutor',
      type: 'userTask',
      name: '导师审批',
      assignee: { source: 'user', value: 'zhang' },
      fieldPermissions: [{ field: 'reason', readonly: true }],
    },
    {
      id: 'gateway-days',
      type: 'exclusiveGateway',
      name: '天数分支',
      gatewayType: 'exclusive',
    },
    {
      id: 'countersign',
      type: 'countersign',
      name: '设备会签',
      assignees: ['li', 'wang', 'zhao'],
      countersign: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
    },
    { id: 'end', type: 'end', name: '结束' },
  ],
  edges: [
    { from: 'start', to: 'tutor' },
    { from: 'tutor', to: 'gateway-days' },
    { from: 'gateway-days', to: 'countersign', condition: 'days > 7' },
    { from: 'gateway-days', to: 'end', default: true },
    { from: 'countersign', to: 'end' },
  ],
};

export const USERS = [
  { id: 'zhang', name: '导师审批人', role: '导师' },
  { id: 'li', name: '院系审批人', role: '院系领导' },
  { id: 'wang', name: '设备管理员', role: '设备管理员' },
  { id: 'zhao', name: '设备负责人', role: '设备负责人' },
];
