import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import DesignerNode from './DesignerNode';
import { USERS } from '../data/orgMock';
import { getApiBase } from '../config';
import { ApiClientError, requestJSON } from '../api/errors';
import {
  type FlowCanvasEdge,
  type FlowCanvasNode,
  type NodeProgress,
  type NodeProgressStatus,
} from '../dsl';

/**
 * 第 5 周：流程进度图。
 * 拉取 GET /api/instance/:id，把实例状态映射到画布节点上：
 * 已走完打勾、当前节点高亮、会签节点显示 n/m，并高亮实际走过的连线。
 * 后端不可达（跨域 / 未启动）时，允许直接粘贴接口返回的 JSON。
 *
 * API 基址优先级：props.apiBase → URL ?api= → localStorage → localhost:3000
 */

const nodeTypes = { designer: DesignerNode };

/** 不生成待办、只做透传的节点类型 */
const PASS_THROUGH_TYPES = new Set(['exclusiveGateway', 'parallelGateway', 'cc', 'autoTask']);

interface InstanceTask {
  id?: string | number;
  nodeId?: string;
  assignee?: string;
  status?: string;
  /** 后端若返回处理时间则展示，字段缺失时自动隐藏 */
  decidedAt?: string;
  updatedAt?: string;
  comment?: string;
}

interface InstanceDetail {
  id?: string | number;
  status?: string;
  currentNode?: string;
  currentNodeId?: string;
  tasks?: InstanceTask[];
}

interface Props {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  /** 外部传入的 API 基址，通常来自 App 层从 URL 读取的 ?api= 参数 */
  apiBase?: string;
  onClose: () => void;
}

const TASK_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: '待处理', cls: 'pending' },
  APPROVED: { label: '已同意', cls: 'done' },
  REJECTED: { label: '已驳回', cls: 'rejected' },
  ABSTAINED: { label: '已弃权', cls: 'cancelled' },
  CANCELLED: { label: '已取消', cls: 'cancelled' },
  TRANSFERRED: { label: '已转交', cls: 'moved' },
  SKIPPED: { label: '已跳过', cls: 'cancelled' },
};

const INSTANCE_STATUS_LABEL: Record<string, string> = {
  RUNNING: '进行中',
  COMPLETED: '已完成',
  REJECTED: '已驳回',
  CANCELLED: '已撤销',
  CREATED: '已创建',
};

function userName(id: string | undefined): string {
  if (!id) return '—';
  return USERS.find((u) => u.id === id)?.name ?? id;
}

function parseInstance(raw: string): { data: InstanceDetail | null; error: string } {
  const text = raw.trim();
  if (!text) return { data: null, error: '' };
  try {
    const parsed = JSON.parse(text) as InstanceDetail;
    if (!parsed || typeof parsed !== 'object') {
      return { data: null, error: 'JSON 内容不是对象' };
    }
    return { data: parsed, error: '' };
  } catch {
    return { data: null, error: 'JSON 解析失败，请检查粘贴内容' };
  }
}

function computeProgress(
  node: FlowCanvasNode,
  inst: InstanceDetail,
  currentNodeId: string | undefined,
): NodeProgress | undefined {
  const type = node.data.nodeType;
  // 网关 / 抄送 / 自动任务不生成待办，进度图上不挂状态标签
  if (type !== 'start' && type !== 'end' && type !== 'userTask' && type !== 'countersign') {
    return undefined;
  }

  const instanceStatus = (inst.status ?? '').toUpperCase();
  const tasks = (inst.tasks ?? []).filter((t) => t.nodeId === node.id);
  const active = tasks.filter((t) => (t.status ?? '').toUpperCase() !== 'CANCELLED');
  const approved = active.filter((t) => (t.status ?? '').toUpperCase() === 'APPROVED').length;
  const pending = active.some((t) => (t.status ?? '').toUpperCase() === 'PENDING');
  const rejected = active.some((t) => (t.status ?? '').toUpperCase() === 'REJECTED');
  const isCurrent = currentNodeId === node.id;

  if (type === 'start') return { status: 'done' };
  if (rejected) return { status: 'rejected', approved, total: active.length };
  if (type === 'end') {
    return { status: instanceStatus === 'COMPLETED' ? 'done' : 'pending' };
  }
  if (isCurrent && instanceStatus === 'RUNNING') {
    return { status: 'current', approved, total: active.length };
  }
  if (active.length > 0 && approved === active.length) {
    return { status: 'done', approved, total: active.length };
  }
  if (pending) {
    return { status: 'pending', approved, total: active.length };
  }
  if (isCurrent) return { status: 'done', approved, total: active.length };
  return { status: 'pending', approved, total: active.length };
}

/**
 * 还原实际走过的路径：
 * 从开始节点沿出线前进，排他网关优先走「目标节点已有状态」的分支，
 * 其次是「能间接到达已发生节点」的分支，用于高亮进度图连线。
 */
function computeTakenPath(
  nodes: FlowCanvasNode[],
  edges: FlowCanvasEdge[],
  occurred: (id: string) => boolean,
): { edgeIds: Set<string>; nodeIds: Set<string> } {
  const outMap = new Map<string, FlowCanvasEdge[]>();
  edges.forEach((e) => {
    outMap.set(e.source, [...(outMap.get(e.source) ?? []), e]);
  });

  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const reaches = (id: string): boolean => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return false;
    if (occurred(id)) {
      memo.set(id, true);
      return true;
    }
    const node = nodes.find((n) => n.id === id);
    if (!node || !PASS_THROUGH_TYPES.has(node.data.nodeType)) {
      memo.set(id, false);
      return false;
    }
    visiting.add(id);
    const ok = (outMap.get(id) ?? []).some((e) => reaches(e.target));
    visiting.delete(id);
    memo.set(id, ok);
    return ok;
  };

  const edgeIds = new Set<string>();
  const nodeIds = new Set<string>();
  const start = nodes.find((n) => n.data.nodeType === 'start');
  if (!start) return { edgeIds, nodeIds };

  let current: string | undefined = start.id;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    nodeIds.add(current);
    const outs: FlowCanvasEdge[] = outMap.get(current) ?? [];
    const chosen: FlowCanvasEdge | undefined =
      outs.find((e) => occurred(e.target)) ?? outs.find((e) => reaches(e.target));
    if (!chosen) break;
    edgeIds.add(chosen.id);
    current = chosen.target;
  }

  return { edgeIds, nodeIds };
}

/** 进度画布：只读，节点配色沿用设计器 */
function ProgressCanvas({
  nodes,
  edges,
  instance,
}: {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  instance: InstanceDetail | null;
}) {
  const { annotatedNodes, takenEdgeIds } = useMemo(() => {
    if (!instance) {
      return { annotatedNodes: nodes, takenEdgeIds: new Set<string>() };
    }
    const currentNodeId = instance.currentNode ?? instance.currentNodeId;
    const statusOf = new Map<string, NodeProgressStatus | undefined>();
    const annotated = nodes.map((n) => {
      const progress = computeProgress(n, instance, currentNodeId);
      statusOf.set(n.id, progress?.status);
      return { ...n, data: { ...n.data, progress } };
    });

    const occurred = (id: string) => {
      const status = statusOf.get(id);
      return status === 'done' || status === 'current' || status === 'rejected';
    };
    const taken = computeTakenPath(nodes, edges, occurred);
    return { annotatedNodes: annotated, takenEdgeIds: taken.edgeIds };
  }, [nodes, edges, instance]);

  const renderedEdges = useMemo(
    () =>
      edges.map((e) => {
        const targetStatus = annotatedNodes.find((n) => n.id === e.target)?.data.progress?.status;
        const taken = takenEdgeIds.has(e.id);
        const stroke =
          targetStatus === 'rejected' ? '#cf1322' : taken ? '#389e0d' : '#bfbfbf';

        return {
          ...e,
          style: { stroke, strokeWidth: taken ? 2.2 : 1.5 },
          label: e.data?.isDefault ? '默认分支' : e.data?.condition,
          labelStyle: {
            fontSize: 11,
            fill: taken ? '#389e0d' : '#8c8c8c',
            fontWeight: taken ? 600 : 400,
          },
        };
      }),
    [edges, annotatedNodes, takenEdgeIds],
  );

  return (
    <ReactFlowProvider>
      <ReactFlow
        nodes={annotatedNodes}
        edges={renderedEdges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </ReactFlowProvider>
  );
}

export default function ProgressModal({ nodes, edges, apiBase, onClose }: Props) {
  const [baseUrl, setBaseUrl] = useState(() => apiBase ?? getApiBase());
  const [instanceId, setInstanceId] = useState('');
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const parsed = useMemo(() => parseInstance(raw), [raw]);
  const instance = parsed.data;

  const loadInstance = async () => {
    const id = instanceId.trim();
    if (!id) {
      setError('请先填写实例 ID');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const base = baseUrl.replace(/\/+$/, '');
      // 后端同时提供 /api/instance/:id 与 /api/instances/:id，这里用单数形式对齐设计文档
      const detail = await requestJSON<InstanceDetail>(
        `${base}/api/instance/${encodeURIComponent(id)}`,
      );
      setRaw(JSON.stringify(detail, null, 2));
    } catch (e) {
      const message =
        e instanceof ApiClientError
          ? e.toDisplay()
          : `请求失败：${e instanceof Error ? e.message : String(e)}。可把接口返回的 JSON 直接粘贴到下方。`;
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const instanceStatus = (instance?.status ?? '').toUpperCase();
  const statusLabel = INSTANCE_STATUS_LABEL[instanceStatus] ?? '未知';

  // 后端未返回 currentNode 时，用第一个待处理任务反推当前节点
  const currentNodeId =
    instance?.currentNode ??
    instance?.currentNodeId ??
    (instance?.tasks ?? []).find((t) => (t.status ?? '').toUpperCase() === 'PENDING')?.nodeId;
  const currentNode =
    nodes.find((n) => n.id === currentNodeId)?.data.label ?? currentNodeId ?? '—';

  // 审批记录：按节点分组，展示处理人 / 结果 / 时间
  const recordGroups = useMemo(() => {
    if (!instance) return [];
    const tasks = instance.tasks ?? [];
    return nodes
      .map((node) => ({
        node,
        items: tasks.filter((t) => t.nodeId === node.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [nodes, instance]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal modal-progress" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">流程进度图</span>
          <button className="config-close" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="progress-toolbar">
          <input
            className="progress-input"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="后端地址"
          />
          <input
            className="progress-input progress-input-id"
            value={instanceId}
            onChange={(e) => setInstanceId(e.target.value)}
            placeholder="实例 ID，如 12"
          />
          <button className="primary" onClick={loadInstance} disabled={loading}>
            {loading ? '加载中…' : '加载进度'}
          </button>
          <button onClick={loadInstance} disabled={loading || !instanceId.trim()}>
            刷新
          </button>
        </div>

        {error && <div className="progress-error">{error}</div>}

        {instance && (
          <div className="progress-summary">
            <span>
              实例 #{instance.id ?? '—'} · {statusLabel}
            </span>
            <span>
              当前节点：<strong>{currentNode}</strong>
            </span>
            <span className="progress-legend">
              <i className="dot done" /> 已走过
              <i className="dot current" /> 进行中
              <i className="dot rejected" /> 已驳回
            </span>
          </div>
        )}

        <div className="progress-body">
          <div className="progress-canvas">
            <ProgressCanvas nodes={nodes} edges={edges} instance={instance} />
          </div>

          {instance && (
            <aside className="progress-records">
              <div className="progress-records-title">
                审批记录
                <span className="count-badge">{instance.tasks?.length ?? 0} 条</span>
              </div>
              {recordGroups.length === 0 ? (
                <div className="progress-records-empty">暂无审批任务</div>
              ) : (
                <div className="progress-record-list">
                  {recordGroups.map(({ node, items }) => (
                    <div key={node.id} className="progress-record-group">
                      <div className="progress-record-node">{node.data.label}</div>
                      {items.map((task, index) => {
                        const meta =
                          TASK_STATUS_META[(task.status ?? '').toUpperCase()] ?? {
                            label: task.status ?? '未知',
                            cls: 'cancelled',
                          };
                        const time = task.decidedAt ?? task.updatedAt;
                        return (
                          <div key={task.id ?? index} className="progress-record-row">
                            <span className="record-user">{userName(task.assignee)}</span>
                            <span className={`record-status ${meta.cls}`}>{meta.label}</span>
                            {time && <span className="record-time">{time}</span>}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>

        <details className="progress-raw">
          <summary>手动粘贴实例 JSON（后端未连通时使用）</summary>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder='{"id":12,"status":"RUNNING","currentNode":"cs","tasks":[{"nodeId":"t1","assignee":"u-3002","status":"APPROVED"}]}'
            rows={4}
          />
        </details>
      </div>
    </div>
  );
}
