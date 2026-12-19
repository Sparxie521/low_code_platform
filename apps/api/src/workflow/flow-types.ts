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

/** 审批人来源（与设计器一侧保持一致） */
export type AssigneeSource = 'user' | 'role' | 'deptLeader' | 'formField';

export interface AssigneeRef {
  source: AssigneeSource;
  value?: string;
}

/** 会签模式：all 全票 / any 或签 / percentage 比例 */
export type CountersignMode = 'all' | 'any' | 'percentage';

export interface CountersignPolicy {
  mode: CountersignMode;
  rejectPolicy: 'oneVoteVeto';
  /**
   * 比例会签阈值，单位百分比（0-100），如 66.67。
   * 判定使用精确比值，不做四舍五入：
   * 3 人 2 票 = 66.666…%，阈值 66.66 达标、66.67 不达标。
   */
  threshold?: number;
}

/** 驳回目标：发起人 / 上一节点 / 指定上游历史节点 */
export type RejectTarget = 'initiator' | 'previous' | 'node';

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  name?: string;
  gatewayType?: 'exclusive' | 'parallel';
  /** 固定审批人（来源只支持 user，其他来源留给后续版本） */
  assignee?: AssigneeRef;
  /** 会签节点的审批人列表（运行态直接读这个） */
  assignees?: string[];
  countersign?: CountersignPolicy;
  /** 抄送节点：抄送对象来源列表 */
  ccTo?: AssigneeRef[];
  reject?: { enabled: boolean; target: RejectTarget; nodeId?: string };
  fieldPermissions?: { field: string; readonly?: boolean; hidden?: boolean }[];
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

/** 任务状态：弃权 / 被关批取消也各占一种，便于统计 n/m */
export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ABSTAINED' | 'CANCELLED';

export interface WorkflowTask {
  id: string;
  instanceId: string;
  nodeId: string;
  nodeName: string;
  assignee: string;
  status: TaskStatus;
  /** 第几次进入该节点（从 1 开始）；驳回后重新进入即新批次 */
  batch: number;
  /** 由谁转交而来（转交代理留痕） */
  transferredFrom?: string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

/** 抄送记录：只留痕，不阻塞流程、无需确认 */
export interface CcRecord {
  at: string;
  nodeId: string;
  nodeName: string;
  recipients: string[];
}

export type WorkflowLogAction =
  | 'start'
  | 'approve'
  | 'reject'
  | 'abstain'
  | 'transfer'
  | 'countersign-done'
  | 'countersign-failed'
  | 'cc'
  | 'rewind'
  | 'late-vote';

export interface WorkflowLog {
  at: string;
  nodeId: string;
  nodeName: string;
  action: WorkflowLogAction;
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
  /** 抄送留痕（不阻塞） */
  ccRecords: CcRecord[];
  /** 每个节点已进入的批次号；用于识别迟到投票 */
  nodeBatches: Record<string, number>;
  /** 已关闭的批次：nodeId → batch 列表 */
  closedBatches: Record<string, number[]>;
  createdAt: string;
  updatedAt: string;
}
