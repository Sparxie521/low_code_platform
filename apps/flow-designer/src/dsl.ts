import type { Edge, Node } from '@xyflow/react';

/** 流程 DSL 节点类型（与 DSL Schema v1 对齐） */
export type FlowNodeType =
  | 'start'
  | 'end'
  | 'userTask'
  | 'countersign'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'cc'
  | 'autoTask';

/** 审批人来源（四种，见第 3 周任务拆解） */
export type AssigneeSource =
  'user' | 'role' | 'department' | 'catalog' | 'deptLeader' | 'formField';

export interface AssigneeConfig {
  source: AssigneeSource;
  /**
   * user: 用户 id；role: 角色 id；formField: 表单人员字段路径（如 applicant.tutor）
   * deptLeader（发起人部门负责人）由运行时解析，无需 value
   */
  value?: string;
}

/** 字段权限：到该节点时字段是否只读 */
export interface FieldPermission {
  field: string;
  readonly: boolean;
}

/** 会签模式：all = 全员同意；any = 任一同意（或签）；percentage = 按比例通过 */
export type CountersignMode = 'all' | 'any' | 'percentage';

export interface CountersignPolicy {
  mode: CountersignMode;
  /** 一票否决：任一人驳回直接终止实例（与后端会签实现一致） */
  rejectPolicy: 'oneVoteVeto';
  /**
   * 比例会签阈值（百分比 0-100），仅 mode='percentage' 时生效。
   * 后端按精确比值判定，不做四舍五入：
   * 3 人 2 票 = 66.666…%，阈值 66.66 达标、66.67 不达标。
   */
  threshold?: number;
}

export interface CountersignConfig {
  /**
   * 会签人来源列表。每个来源运行时可能解析为多人，
   * 实际待办数 N = 解析后的总人数。
   */
  assignees: AssigneeConfig[];
  policy: CountersignPolicy;
}

/** 驳回目标：发起人 / 上一节点 / 指定上游历史节点 */
export type RejectTargetType = 'initiator' | 'previous' | 'node';

export interface RejectConfig {
  enabled: boolean;
  target: RejectTargetType;
  /** target = node 时指向的上游节点 id */
  nodeId?: string;
}

export type GatewayType = 'exclusive' | 'parallel';

/** 需要配置审批人的节点类型 */
export const APPROVAL_NODE_TYPES: FlowNodeType[] = ['userTask', 'countersign'];

export const ASSIGNEE_SOURCE_META: Record<AssigneeSource, { label: string; hint: string }> = {
  user: { label: '指定某个人', hint: '从用户列表里选一个固定审批人' },
  role: { label: '指定某个角色', hint: '从指定角色的有效用户中选取审批人' },
  department: { label: '指定部门', hint: '从指定部门的有效用户中选取审批人' },
  catalog: { label: '已配置的审批人来源', hint: '使用系统管理中配置的审批人来源' },
  deptLeader: { label: '发起人部门负责人', hint: '按申请人所在部门自动解析' },
  formField: { label: '取表单人员字段', hint: '如 applicant.tutor，由表单数据决定' },
};

export const COUNTERSIGN_MODE_META: Record<
  CountersignMode,
  { label: string; hint: string; planned?: boolean }
> = {
  all: {
    label: '全票通过（会签）',
    hint: '所有人同意后自动流转；任一人驳回即终止',
  },
  any: {
    label: '任一通过（或签）',
    hint: '一人同意即通过，其余待办自动失效',
  },
  percentage: {
    label: '按比例通过',
    hint: '同意票占比达到阈值即通过，如 3 人 2 票 = 66.67%',
  },
};

export const REJECT_TARGET_META: Record<RejectTargetType, { label: string; hint: string }> = {
  initiator: { label: '发起人', hint: '退回发起人修改后重新提交' },
  previous: { label: '上一节点', hint: '回到当前节点的直接上游节点' },
  node: { label: '指定历史节点', hint: '在流程的上游路径中任选一个节点' },
};

/** 条件运算符（规则模式） */
export type ConditionOperator = '>' | '>=' | '<' | '<=' | '===' | '!==';

export const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: '>', label: '大于 >' },
  { value: '>=', label: '大于等于 >=' },
  { value: '<', label: '小于 <' },
  { value: '<=', label: '小于等于 <=' },
  { value: '===', label: '等于 ===' },
  { value: '!==', label: '不等于 !==' },
];

export interface ConditionRule {
  field: string;
  operator: ConditionOperator;
  value: string;
}

export type ConditionMode = 'rule' | 'expression';

export type FlowCanvasEdgeData = {
  mode?: ConditionMode;
  condition?: string;
  isDefault?: boolean;
  rule?: ConditionRule;
};

export type FlowCanvasEdge = Edge<FlowCanvasEdgeData>;

export interface FlowDSLNode {
  id: string;
  type: FlowNodeType;
  name?: string;
  gatewayType?: GatewayType;
  assignee?: AssigneeConfig;
  /** 会签节点的设计态配置（来源、模式、驳回策略），供设计器回显 */
  countersign?: CountersignConfig;
  /**
   * 会签节点的运行态审批人：扁平用户 id 数组，后端引擎直接读取并逐人生成待办。
   * 由 countersign.assignees 中「指定某个人」的来源展开而来，无法静态展开的
   * 动态来源（角色 / 部门负责人 / 表单字段）不会出现在这里。
   */
  assignees?: string[];
  /** 抄送节点的抄送对象（不阻塞流程、无需确认） */
  ccTo?: AssigneeConfig[];
  reject?: RejectConfig;
  fieldPermissions?: FieldPermission[];
}

export interface FlowDSLEdge {
  from: string;
  to: string;
  /** 条件表达式，如 days > 7；按 edges 数组顺序优先匹配 */
  condition?: string;
  /** 默认分支：无任何条件命中时走这条出线 */
  default?: boolean;
}

export interface FlowDSL {
  id: string;
  version: number;
  name: string;
  nodes: FlowDSLNode[];
  edges: FlowDSLEdge[];
}

/** 运行态节点状态（第 5 周：流程进度图） */
export type NodeProgressStatus = 'done' | 'current' | 'pending' | 'rejected';

export interface NodeProgress {
  status: NodeProgressStatus;
  /** 会签节点已同意人数 */
  approved?: number;
  /** 会签节点应参与人数（不含已取消） */
  total?: number;
}

/** 画布节点的 data 结构 */
export interface FlowCanvasNodeData extends Record<string, unknown> {
  nodeType: FlowNodeType;
  label: string;
  assignee?: AssigneeConfig;
  countersign?: CountersignConfig;
  /** 抄送节点的抄送对象 */
  ccTo?: AssigneeConfig[];
  reject?: RejectConfig;
  fieldPermissions?: FieldPermission[];
  /** 仅在流程进度图中注入，编辑态为空 */
  progress?: NodeProgress;
}

export type FlowCanvasNode = Node<FlowCanvasNodeData>;

/**
 * 把审批人配置展开为后端可识别的用户 id 数组。
 * 后端统一读取节点上的扁平 assignees（普通审批 1 人、会签多人），
 * 角色 / 部门负责人 / 表单字段属于运行时动态解析，设计器无法静态展开。
 */
export function resolveAssigneeUserIds(assignee: AssigneeConfig | undefined): string[] {
  if (!assignee || assignee.source !== 'user') return [];
  const id = assignee.value?.trim();
  return id ? [id] : [];
}

export function resolveCountersignUserIds(config: CountersignConfig | undefined): string[] {
  return resolveAssigneeListUserIds(config?.assignees);
}

/** 把审批人来源列表里能静态确定的用户 id 摊平成去重数组（会签 / 抄送共用） */
export function resolveAssigneeListUserIds(list: AssigneeConfig[] | undefined): string[] {
  const ids = (list ?? [])
    .filter((a) => a.source === 'user')
    .map((a) => a.value?.trim() ?? '')
    .filter(Boolean);
  return [...new Set(ids)];
}

export const NODE_TYPE_META: Record<FlowNodeType, { label: string; color: string; bg: string }> = {
  start: { label: '开始', color: '#389e0d', bg: '#f6ffed' },
  end: { label: '结束', color: '#cf1322', bg: '#fff1f0' },
  userTask: { label: '审批', color: '#0958d9', bg: '#e6f4ff' },
  countersign: { label: '会签', color: '#531dab', bg: '#f9f0ff' },
  exclusiveGateway: { label: '排他网关', color: '#d46b08', bg: '#fff7e6' },
  parallelGateway: { label: '并行网关', color: '#c41d7f', bg: '#fff0f6' },
  cc: { label: '抄送', color: '#08979c', bg: '#e6fffb' },
  autoTask: { label: '自动任务', color: '#1d39c4', bg: '#f0f5ff' },
};

/** 流程元信息：设计器可编辑的 id / 名称 / 版本 */
export interface FlowMeta {
  id: string;
  name: string;
  version: number;
}

/** 把画布内容转成流程 DSL（节点配置、会签参数、驳回目标、分支条件一并写入） */
export function toFlowDSL(
  nodes: FlowCanvasNode[],
  edges: FlowCanvasEdge[],
  meta?: Partial<FlowMeta>,
): FlowDSL {
  return {
    id: meta?.id ?? 'flow_demo',
    version: meta?.version ?? 1,
    name: meta?.name ?? '设备借用审批流程',
    nodes: nodes.map((n) => {
      const node: FlowDSLNode = {
        id: n.id,
        type: n.data.nodeType,
        name: n.data.label,
      };

      if (n.data.nodeType === 'exclusiveGateway') node.gatewayType = 'exclusive';
      if (n.data.nodeType === 'parallelGateway') node.gatewayType = 'parallel';
      if (n.data.assignee) {
        node.assignee = n.data.assignee;
        node.assignees = resolveAssigneeUserIds(n.data.assignee);
      }
      if (n.data.countersign) {
        node.countersign = n.data.countersign;
        node.assignees = resolveCountersignUserIds(n.data.countersign);
      }
      if (n.data.ccTo?.length) {
        node.ccTo = n.data.ccTo;
        node.assignees = resolveAssigneeListUserIds(n.data.ccTo);
      }
      if (n.data.reject) node.reject = n.data.reject;
      if (n.data.fieldPermissions?.length) {
        node.fieldPermissions = n.data.fieldPermissions;
      }
      return node;
    }),
    edges: edges.map((e) => {
      const edge: FlowDSLEdge = { from: e.source, to: e.target };
      const condition = e.data?.condition?.trim();
      if (condition) edge.condition = condition;
      if (e.data?.isDefault) edge.default = true;
      return edge;
    }),
  };
}

/**
 * DSL 反序列化：把保存过的流程定义还原成画布状态（草稿重开 / 导入 JSON）。
 * 位置信息不存进 DSL，统一交给 autoLayout 重新排版。
 */
export function fromFlowDSL(dsl: FlowDSL): {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  meta: FlowMeta;
} {
  const nodes: FlowCanvasNode[] = dsl.nodes.map((n) => {
    const data: FlowCanvasNodeData = {
      nodeType: n.type,
      label: n.name?.trim() || NODE_TYPE_META[n.type]?.label || n.type,
    };
    if (n.assignee) data.assignee = n.assignee;
    if (n.countersign) data.countersign = n.countersign;
    if (n.ccTo?.length) data.ccTo = n.ccTo;
    if (n.reject) data.reject = n.reject;
    if (n.fieldPermissions?.length) data.fieldPermissions = n.fieldPermissions;
    return { id: n.id, type: 'designer', position: { x: 0, y: 0 }, data };
  });

  const edges: FlowCanvasEdge[] = dsl.edges.map((e) => ({
    id: `e-${e.from}-${e.to}`,
    source: e.from,
    target: e.to,
    data: {
      mode: e.condition?.trim() ? 'expression' : 'rule',
      condition: e.condition,
      isDefault: e.default,
    },
  }));

  return { nodes, edges, meta: { id: dsl.id, name: dsl.name, version: dsl.version } };
}

/** 规则模式 → 表达式，文本值自动加引号 */
export function composeCondition(rule: ConditionRule): string {
  const value = rule.value.trim();
  if (!value) return '';
  const literal = /^-?\d+(\.\d+)?$/.test(value)
    ? value
    : `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return `${rule.field} ${rule.operator} ${literal}`;
}

/**
 * 校验条件表达式：只做语法与字段合法性的静态检查，不执行表达式。
 * formFieldNames 为空时跳过字段存在性校验（供脱离表单的纯 DSL 校验使用）。
 */
export function validateConditionExpression(
  expression: string,
  formFieldNames: string[] = [],
): string[] {
  const problems: string[] = [];
  const expr = expression.trim();
  if (!expr) return ['条件表达式为空'];

  if (/[;`{}[\]]/.test(expr)) {
    problems.push('包含不允许的符号（; ` {} []）');
    return problems;
  }

  // 字符串字面量替换后再检查字符，避免中文值被误判
  const withoutStrings = expr.replace(/(['"])(?:\\.|(?!\1).)*\1/g, '""');
  if (!/^[\w\s.+\-*/%<>=!&|()'",]*$/.test(withoutStrings)) {
    problems.push('包含无法识别的字符');
    return problems;
  }
  if (
    /\b(function|return|new|eval|typeof|instanceof|constructor|prototype|this)\b/.test(
      withoutStrings,
    )
  ) {
    problems.push('包含不允许的关键字');
    return problems;
  }

  let depth = 0;
  for (const ch of withoutStrings) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth < 0) break;
  }
  if (depth !== 0) problems.push('括号不匹配');

  const reserved = new Set([
    'true',
    'false',
    'null',
    'undefined',
    'includes',
    'startsWith',
    'endsWith',
  ]);
  const identifiers = withoutStrings.match(/[A-Za-z_][A-Za-z0-9_.]*/g) ?? [];
  const fieldSet = new Set(formFieldNames);
  for (const id of identifiers) {
    if (reserved.has(id)) continue;
    const base = id.split('.')[0] ?? id;
    if (reserved.has(base)) continue;
    if (fieldSet.size > 0 && !fieldSet.has(base)) {
      problems.push(`引用了表单中不存在的字段「${id}」`);
    }
  }

  try {
    // 仅编译、不执行；语法错误会在编译期抛出
    new Function(`return (${expr});`);
  } catch {
    problems.push('表达式语法不合法');
  }

  return problems;
}

interface EdgeLike {
  source: string;
  target: string;
}

/** 当前节点的所有上游（祖先）节点 id */
export function getAncestorIds(nodeId: string, edges: EdgeLike[]): Set<string> {
  const ancestors = new Set<string>();
  const visited = new Set<string>([nodeId]);
  const stack = [nodeId];

  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const edge of edges) {
      if (edge.target !== current || visited.has(edge.source)) continue;
      visited.add(edge.source);
      ancestors.add(edge.source);
      stack.push(edge.source);
    }
  }

  return ancestors;
}

/** 有向图找环，返回环上的节点 id 路径；无环返回 null */
function findCycle(nodeIds: string[], adjacency: Map<string, string[]>): string[] | null {
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);

    for (const next of adjacency.get(id) ?? []) {
      if (!state.has(next)) state.set(next, 0);
      const nextState = state.get(next)!;
      if (nextState === 1) {
        const startIndex = stack.indexOf(next);
        return stack.slice(startIndex).concat(next);
      }
      if (nextState === 0) {
        const found = dfs(next);
        if (found) return found;
      }
    }

    state.set(id, 2);
    stack.pop();
    return null;
  };

  for (const id of nodeIds) {
    if ((state.get(id) ?? 0) !== 0) continue;
    const found = dfs(id);
    if (found) return found;
  }
  return null;
}

/** 校验 DSL 是否合法，返回问题列表（空数组 = 合法） */
export function validateFlowDSL(dsl: FlowDSL, formFieldNames: string[] = []): string[] {
  const problems: string[] = [];
  const nodeIds = new Set(dsl.nodes.map((n) => n.id));
  const nodeById = new Map(dsl.nodes.map((n) => [n.id, n]));
  const labelOf = (node: FlowDSLNode) => `${node.name ?? node.type}(${node.id})`;
  const labelOfId = (id: string) => {
    const node = nodeById.get(id);
    return node ? labelOf(node) : id;
  };

  const starts = dsl.nodes.filter((n) => n.type === 'start');
  if (starts.length === 0) problems.push('缺少开始节点');
  if (starts.length > 1) problems.push(`开始节点只能有 1 个，当前有 ${starts.length} 个`);

  const ends = dsl.nodes.filter((n) => n.type === 'end');
  if (ends.length === 0) problems.push('缺少结束节点');

  for (const e of dsl.edges) {
    if (!nodeIds.has(e.from)) problems.push(`连线起点 ${e.from} 不存在`);
    if (!nodeIds.has(e.to)) problems.push(`连线终点 ${e.to} 不存在`);
  }

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const e of dsl.edges) {
    outgoing.set(e.from, (outgoing.get(e.from) ?? 0) + 1);
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
    if (nodeIds.has(e.from) && nodeIds.has(e.to)) {
      adjacency.set(e.from, [...(adjacency.get(e.from) ?? []), e.to]);
    }
  }

  const cycle = findCycle([...nodeIds], adjacency);
  if (cycle) {
    problems.push(`流程存在环：${cycle.map(labelOfId).join(' → ')}`);
  }

  const start = starts.length === 1 ? starts[0] : undefined;
  if (start) {
    const reachable = new Set<string>([start.id]);
    for (const id of reachable) {
      for (const target of adjacency.get(id) ?? []) reachable.add(target);
    }
    for (const node of dsl.nodes) {
      if (!reachable.has(node.id) && (incoming.get(node.id) ?? 0) > 0) {
        problems.push(`节点 ${labelOf(node)} 从开始节点不可达`);
      }
    }
  }

  const edgePairs = dsl.edges.map((e) => ({ source: e.from, target: e.to }));
  const ancestorCache = new Map<string, Set<string>>();
  const ancestorsOf = (id: string) => {
    let cached = ancestorCache.get(id);
    if (!cached) {
      cached = getAncestorIds(id, edgePairs);
      ancestorCache.set(id, cached);
    }
    return cached;
  };

  for (const n of dsl.nodes) {
    const inCount = incoming.get(n.id) ?? 0;
    const outCount = outgoing.get(n.id) ?? 0;
    const label = labelOf(n);

    if (n.type === 'start') {
      if (inCount > 0) problems.push(`开始节点 ${label} 不能有入线`);
      if (outCount === 0) problems.push(`开始节点 ${label} 没有出线`);
    } else if (n.type === 'end') {
      if (outCount > 0) problems.push(`结束节点 ${label} 不能有出线`);
      if (inCount === 0) problems.push(`结束节点 ${label} 没有入线`);
    } else if (inCount === 0 && outCount === 0) {
      problems.push(`节点 ${label} 是孤立节点`);
    } else if (inCount === 0) {
      problems.push(`节点 ${label} 没有入线，从开始节点不可达`);
    } else if (outCount === 0) {
      problems.push(`节点 ${label} 没有出线，无法到达结束节点`);
    }

    // 分支必须落在显式网关上，避免普通节点多出线语义含糊
    if (outCount > 1 && n.type !== 'exclusiveGateway' && n.type !== 'parallelGateway') {
      problems.push(`节点 ${label} 有多条出线，条件分支请改用排他网关`);
    }

    if (n.type === 'userTask') {
      if (!n.assignee) {
        problems.push(`审批节点 ${label} 未配置审批人`);
      } else if (n.assignee.source !== 'deptLeader' && !n.assignee.value?.trim()) {
        problems.push(
          `审批节点 ${label} 的审批人来源「${ASSIGNEE_SOURCE_META[n.assignee.source].label}」未选择具体值`,
        );
      }
      if (
        n.assignee &&
        ['deptLeader', 'formField'].includes(n.assignee.source) &&
        (n.assignees?.length ?? 0) === 0
      ) {
        problems.push(
          `审批节点 ${label} 的审批人来源「${ASSIGNEE_SOURCE_META[n.assignee.source].label}」无法展开为后端用户 id，请改为「指定某个人」`,
        );
      }
    }

    if (n.type === 'countersign') {
      const assignees = n.countersign?.assignees ?? [];
      if (assignees.length === 0) {
        problems.push(`会签节点 ${label} 未配置会签人（n = 0 不合法）`);
      }
      assignees.forEach((assignee, index) => {
        if (assignee.source !== 'deptLeader' && !assignee.value?.trim()) {
          problems.push(
            `会签节点 ${label} 第 ${index + 1} 个来源「${ASSIGNEE_SOURCE_META[assignee.source].label}」未选择具体值`,
          );
        }
      });
      if (n.countersign) {
        const mode = n.countersign.policy.mode;
        if (mode !== 'all' && mode !== 'any' && mode !== 'percentage') {
          problems.push(`会签节点 ${label} 的模式不合法`);
        }
        if (mode === 'percentage') {
          const threshold = n.countersign.policy.threshold;
          if (typeof threshold !== 'number' || Number.isNaN(threshold)) {
            problems.push(`会签节点 ${label} 选择了按比例通过，但未填写通过阈值`);
          } else if (threshold <= 0 || threshold > 100) {
            problems.push(`会签节点 ${label} 的通过阈值需在 0～100 之间，当前 ${threshold}`);
          }
        }
      }
      // 后端引擎只遍历节点上的扁平 assignees 用户 id 数组生成待办，
      // 动态来源无法静态展开，会导致后端起流程时少人生成待办
      const dynamicSources = assignees.filter((a) => a.source !== 'user');
      if (dynamicSources.length > 0) {
        problems.push(
          `会签节点 ${label} 含运行时动态来源（${[
            ...new Set(dynamicSources.map((a) => ASSIGNEE_SOURCE_META[a.source].label)),
          ].join('、')}），后端只解析用户 id 数组，请改为「指定某个人」`,
        );
      }
    }

    if (n.type === 'cc') {
      const ccTo = n.ccTo ?? [];
      if (ccTo.length === 0) {
        problems.push(`抄送节点 ${label} 未配置抄送人`);
      }
      ccTo.forEach((assignee, index) => {
        if (assignee.source !== 'deptLeader' && !assignee.value?.trim()) {
          problems.push(
            `抄送节点 ${label} 第 ${index + 1} 个来源「${ASSIGNEE_SOURCE_META[assignee.source].label}」未选择具体值`,
          );
        }
      });
      const dynamicSources = ccTo.filter((a) => a.source !== 'user');
      if (dynamicSources.length > 0) {
        problems.push(
          `抄送节点 ${label} 含运行时动态来源（${[
            ...new Set(dynamicSources.map((a) => ASSIGNEE_SOURCE_META[a.source].label)),
          ].join('、')}），后端只解析用户 id 数组，请改为「指定某个人」`,
        );
      }
    }

    if (n.reject?.enabled) {
      if (n.reject.target === 'previous' && inCount === 0) {
        problems.push(`节点 ${label} 没有上一节点，不能驳回到上一节点`);
      }
      if (n.reject.target === 'node') {
        if (!n.reject.nodeId) {
          problems.push(`节点 ${label} 驳回到指定节点但未选择目标`);
        } else {
          const target = nodeById.get(n.reject.nodeId);
          if (!target) {
            problems.push(`节点 ${label} 的驳回目标 ${n.reject.nodeId} 不存在`);
          } else if (target.type === 'start') {
            problems.push(`节点 ${label} 的驳回目标是开始节点，请改用「发起人」`);
          } else if (!ancestorsOf(n.id).has(n.reject.nodeId)) {
            problems.push(`节点 ${label} 的驳回目标 ${labelOf(target)} 不在其上游路径上`);
          }
        }
      }
    }

    // 排他网关出线：≥2 条、1 条默认、其余都必须有条件
    if (n.type === 'exclusiveGateway' && outCount > 0) {
      const outs = dsl.edges.filter((e) => e.from === n.id);
      const defaults = outs.filter((e) => e.default);
      if (outs.length < 2) {
        problems.push(`排他网关 ${label} 至少需要 2 条出线`);
      }
      if (defaults.length === 0) {
        problems.push(`排他网关 ${label} 缺少默认分支（兜底）`);
      } else if (defaults.length > 1) {
        problems.push(`排他网关 ${label} 只能有 1 条默认分支，当前 ${defaults.length} 条`);
      }
      for (const e of outs) {
        if (e.default) {
          if (e.condition?.trim()) {
            problems.push(`排他网关 ${label} 的默认分支不能同时配置条件`);
          }
        } else if (!e.condition?.trim()) {
          problems.push(`排他网关 ${label} 到 ${labelOfId(e.to)} 的连线缺少条件表达式`);
        }
      }
    }
  }

  // 条件只允许挂在排他网关的出线上，并校验表达式
  for (const e of dsl.edges) {
    const source = nodeById.get(e.from);
    const hasBranchConfig = Boolean(e.condition?.trim()) || Boolean(e.default);
    if (source && hasBranchConfig && source.type !== 'exclusiveGateway') {
      problems.push(
        `连线 ${labelOf(source)} → ${labelOfId(e.to)} 的条件/默认分支只能配置在排他网关的出线上`,
      );
    }
    if (e.condition?.trim()) {
      for (const p of validateConditionExpression(e.condition, formFieldNames)) {
        problems.push(`连线 ${labelOfId(e.from)} → ${labelOfId(e.to)}：${p}`);
      }
    }
  }

  return problems;
}

/** 触发浏览器下载 JSON 文件 */
export function downloadJSON(dsl: FlowDSL, errors: string[]): void {
  const payload = errors.length === 0 ? dsl : { ...dsl, _invalid: errors };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${dsl.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
