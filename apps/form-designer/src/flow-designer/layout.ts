import type { FlowCanvasEdge, FlowCanvasNode } from './dsl';

/**
 * 流程自动排版（第 5 周）：
 * 按拓扑层级从左到右排布，同一层级的节点纵向错开。
 * 不引入额外依赖，用 BFS 求层级 + 重心排序 + 动态列宽。
 */

const H_GAP = 80; // 相邻两列之间的最小空隙
const V_GAP = 140; // 同层节点之间的垂直间距
const BASE_X = 40;
const MIN_NODE_WIDTH = 130;

/** 按标题长度估算卡片宽度，避免长名称节点横向贴在一起 */
function estimateWidth(node: FlowCanvasNode): number {
  const chars = node.data.label?.length ?? 2;
  return Math.max(MIN_NODE_WIDTH, chars * 14 + 46);
}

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

  const levels = [...groups.keys()].sort((a, b) => a - b);

  // 每一列的 x 按该列最宽节点动态推进，长标题不会压到下一列
  const levelX = new Map<number, number>();
  let cursorX = BASE_X;
  for (const lv of levels) {
    const group = groups.get(lv) ?? [];
    levelX.set(lv, cursorX);
    const width = group.reduce((max, n) => Math.max(max, estimateWidth(n)), MIN_NODE_WIDTH);
    cursorX += width + H_GAP;
  }

  const positions = new Map<string, { x: number; y: number }>();

  // 逐列布局：
  // 1. 同层按父节点平均纵坐标排序（重心法），减少连线交叉
  // 2. 被"岔路"绕过的节点（父节点还有更远的出线）向上错开，
  //    避免默认分支的直线从该节点身上穿过去
  for (const lv of levels) {
    const group = groups.get(lv) ?? [];
    const x = levelX.get(lv) ?? BASE_X;

    const keyed = group.map((n) => {
      const parentIds = edges.filter((e) => e.target === n.id).map((e) => e.source);
      const parentYs = parentIds
        .map((id) => positions.get(id)?.y)
        .filter((y): y is number => y !== undefined);
      const base =
        parentYs.length > 0
          ? parentYs.reduce((sum, y) => sum + y, 0) / parentYs.length
          : n.position.y;

      const bypassed = parentIds.some((p) =>
        edges.some((e) => e.source === p && (level.get(e.target) ?? -1) > lv),
      );

      return { node: n, key: base + (bypassed ? -Math.round(V_GAP * 0.6) : 0) };
    });

    keyed.sort((a, b) => a.key - b.key || a.node.position.y - b.node.position.y);

    const baseY = keyed.reduce((sum, item) => sum + item.key, 0) / keyed.length;
    const offset = (keyed.length - 1) / 2;
    keyed.forEach(({ node }, index) => {
      positions.set(node.id, {
        x,
        y: baseY + (index - offset) * V_GAP,
      });
    });
  }

  return nodes.map((n) => {
    const position = positions.get(n.id);
    return position ? { ...n, position } : n;
  });
}
