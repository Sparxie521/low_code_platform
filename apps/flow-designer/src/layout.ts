import type { FlowCanvasEdge, FlowCanvasNode } from './dsl';

/**
 * 流程自动排版（第 5 周）：
 * 按拓扑层级从左到右排布，同一层级的节点纵向错开。
 * 不引入额外依赖，用 BFS 求层级 + 组内居中。
 */

const H_GAP = 230; // 相邻层之间的水平间距
const V_GAP = 130; // 同层节点之间的垂直间距
const BASE_X = 40;
const CENTER_Y = 220;

export function autoLayout(
  nodes: FlowCanvasNode[],
  edges: FlowCanvasEdge[],
): FlowCanvasNode[] {
  if (nodes.length === 0) return nodes;

  const idSet = new Set(nodes.map((n) => n.id));
  const outMap = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  nodes.forEach((n) => {
    outMap.set(n.id, []);
    indegree.set(n.id, 0);
  });

  edges.forEach((e) => {
    if (!idSet.has(e.source) || !idSet.has(e.target)) return;
    outMap.get(e.source)?.push(e.target);
    indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
  });

  // 起点：入度为 0 的节点；整张图成环时退化为第一个节点
  let roots = nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const firstNode = nodes[0];
  if (roots.length === 0 && firstNode) roots = [firstNode.id];

  const level = new Map<string, number>();
  const queue: string[] = [];
  roots.forEach((id) => {
    level.set(id, 0);
    queue.push(id);
  });

  // guard 防止环导致死循环
  let guard = 0;
  const maxGuard = nodes.length * nodes.length + nodes.length;
  while (queue.length > 0 && guard < maxGuard) {
    guard += 1;
    const current = queue.shift() as string;
    const currentLevel = level.get(current) ?? 0;
    for (const next of outMap.get(current) ?? []) {
      const nextLevel = Math.max(currentLevel + 1, level.get(next) ?? 0);
      if (level.get(next) !== nextLevel) {
        level.set(next, nextLevel);
        queue.push(next);
      }
    }
  }

  const reachableMax = level.size > 0 ? Math.max(...level.values()) : 0;
  const groups = new Map<number, FlowCanvasNode[]>();
  nodes.forEach((n) => {
    // 不可达节点（孤立 / 环外）统一放到最右侧一列，避免遮住主链路
    const lv = level.get(n.id) ?? reachableMax + 1;
    const group = groups.get(lv) ?? [];
    group.push(n);
    groups.set(lv, group);
  });

  const positions = new Map<string, { x: number; y: number }>();
  [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .forEach(([lv, group]) => {
      // 保留原有上下相对顺序，分支节点不会来回跳
      const ordered = [...group].sort((a, b) => a.position.y - b.position.y);
      const offset = (ordered.length - 1) / 2;
      ordered.forEach((n, index) => {
        positions.set(n.id, {
          x: BASE_X + lv * H_GAP,
          y: CENTER_Y + (index - offset) * V_GAP,
        });
      });
    });

  return nodes.map((n) => {
    const position = positions.get(n.id);
    return position ? { ...n, position } : n;
  });
}
