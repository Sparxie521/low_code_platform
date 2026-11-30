/** 与流程设计器（apps/flow-designer/src/dsl.ts）的 FlowDSL 对齐的运行态子集 */
export type FlowNodeType =
  | 'start'
  | 'end'
  | 'userTask'
  | 'countersign'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'cc'
  | 'autoTask';

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  name?: string;
  gatewayType?: 'exclusive' | 'parallel';
  /** 固定审批人（来源只支持 user，其他来源留给后续版本） */
  assignee?: { source: 'user' | 'role' | 'deptLeader' | 'formField'; value?: string };
  /** 会签节点的审批人列表（运行态直接读这个） */
  assignees?: string[];
  countersign?: { mode: 'all' | 'any'; rejectPolicy: 'oneVoteVeto' };
  reject?: { enabled: boolean; target: 'initiator' | 'previous' | 'node'; nodeId?: string };
  fieldPermissions?: { field: string; readonly: boolean }[];
}

export interface FlowEdge {
  from: string;
  to: string;
  /** 条件表达式，如 days > 7；按 edges 顺序优先匹配 */
  condition?: string;
  /** 默认分支：没有条件命中时走这条 */
  default?: boolean;
}

export interface FlowDSL {
  id: string;
  version: number;
  name: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export type InstanceStatus = 'RUNNING' | 'COMPLETED' | 'REJECTED';
export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WorkflowTask {
  id: string;
  instanceId: string;
  nodeId: string;
  nodeName: string;
  assignee: string;
  status: TaskStatus;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowLog {
  at: string;
  nodeId: string;
  nodeName: string;
  action: 'start' | 'approve' | 'reject' | 'countersign-done';
  actor: string;
  comment?: string;
}

export interface WorkflowInstance {
  id: string;
  flowId: string;
  flowVersion: number;
  title: string;
  applicant: string;
  formData: Record<string, unknown>;
  currentNodeId: string | null;
  status: InstanceStatus;
  tasks: WorkflowTask[];
  logs: WorkflowLog[];
  createdAt: string;
  updatedAt: string;
}
