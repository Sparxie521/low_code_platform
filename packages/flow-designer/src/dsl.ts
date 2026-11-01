import type { Node, Edge } from '@xyflow/react';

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

export interface FlowDSLNode {
  id: string;
  type: FlowNodeType;
  name?: string;
}

export interface FlowDSLEdge {
  from: string;
  to: string;
  condition?: string;
  default?: boolean;
}

export interface FlowDSL {
  id: string;
  version: number;
  name: string;
  nodes: FlowDSLNode[];
  edges: FlowDSLEdge[];
}

/** 画布节点的 data 结构 */
export type FlowCanvasNode = Node<{ nodeType: FlowNodeType; label: string }>;

export const NODE_TYPE_META: Record<
  FlowNodeType,
  { label: string; color: string; bg: string }
> = {
  start: { label: '开始', color: '#389e0d', bg: '#f6ffed' },
  end: { label: '结束', color: '#cf1322', bg: '#fff1f0' },
  userTask: { label: '审批', color: '#0958d9', bg: '#e6f4ff' },
  countersign: { label: '会签', color: '#531dab', bg: '#f9f0ff' },
  exclusiveGateway: { label: '排他网关', color: '#d46b08', bg: '#fff7e6' },
  parallelGateway: { label: '并行网关', color: '#c41d7f', bg: '#fff0f6' },
  cc: { label: '抄送', color: '#08979c', bg: '#e6fffb' },
  autoTask: { label: '自动任务', color: '#1d39c4', bg: '#f0f5ff' },
};

/** 把画布内容转成流程 DSL */
export function toFlowDSL(nodes: FlowCanvasNode[], edges: Edge[]): FlowDSL {
  return {
    id: 'flow_demo',
    version: 1,
    name: '未命名流程',
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.nodeType,
      name: n.data.label,
    })),
    edges: edges.map((e) => ({ from: e.source, to: e.target })),
  };
}

/** 校验 DSL 是否合法，返回问题列表（空数组 = 合法） */
export function validateFlowDSL(dsl: FlowDSL): string[] {
  const problems: string[] = [];
  const nodeIds = new Set(dsl.nodes.map((n) => n.id));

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
  for (const e of dsl.edges) {
    outgoing.set(e.from, (outgoing.get(e.from) ?? 0) + 1);
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  }

  for (const n of dsl.nodes) {
    const inCount = incoming.get(n.id) ?? 0;
    const outCount = outgoing.get(n.id) ?? 0;
    const label = `${n.name ?? n.type}(${n.id})`;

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
