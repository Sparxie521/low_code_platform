import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import DesignerNode from './DesignerNode';
import {
  type FlowCanvasEdge,
  type FlowCanvasNode,
  type NodeProgress,
} from '../dsl';

/**
 * 第 5 周：流程进度图。
 * 拉取 GET /api/instance/:id，把实例状态映射到画布节点上：
 * 已走完打勾、当前节点高亮、会签节点显示 n/m。
 * 后端不可达（跨域 / 未启动）时，允许直接粘贴接口返回的 JSON。
 */

const DEFAULT_BASE_URL = 'http://10.101.181.132:3000';

const nodeTypes = { designer: DesignerNode };

interface InstanceTask {
  id?: string | number;
  nodeId?: string;
  assignee?: string;
  status?: string;
}

interface InstanceDetail {
  id?: string | number;
  status?: string;
  currentNode?: string;
  tasks?: InstanceTask[];
}

interface Props {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  onClose: () => void;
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
): NodeProgress | undefined {
  const type = node.data.nodeType;
  // 网关 / 抄送 / 自动任务不生成待办，进度图上不高亮
  if (type !== 'start' && type !== 'end' && type !== 'userTask' && type !== 'countersign') {
    return undefined;
  }

  const instanceStatus = (inst.status ?? '').toUpperCase();
  const tasks = (inst.tasks ?? []).filter((t) => t.nodeId === node.id);
  const active = tasks.filter((t) => (t.status ?? '').toUpperCase() !== 'CANCELLED');
  const approved = active.filter((t) => (t.status ?? '').toUpperCase() === 'APPROVED').length;
  const pending = active.some((t) => (t.status ?? '').toUpperCase() === 'PENDING');
  const rejected = active.some((t) => (t.status ?? '').toUpperCase() === 'REJECTED');
  const isCurrent = inst.currentNode === node.id;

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
    return { status: isCurrent ? 'current' : 'pending', approved, total: active.length };
  }
  if (isCurrent) return { status: 'done', approved, total: active.length };
  return { status: 'pending', approved, total: active.length };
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
  const annotatedNodes = useMemo(() => {
    if (!instance) return nodes;
    return nodes.map((n) => ({
      ...n,
      data: { ...n.data, progress: computeProgress(n, instance) },
    }));
  }, [nodes, instance]);

  const renderedEdges = useMemo(
    () =>
      edges.map((e) => ({
        ...e,
        style: { stroke: '#bfbfbf', strokeWidth: 1.5 },
        label: e.data?.isDefault ? '默认分支' : e.data?.condition,
        labelStyle: { fontSize: 11, fill: '#8c8c8c' },
      })),
    [edges],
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

export default function ProgressModal({ nodes, edges, onClose }: Props) {
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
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
      const url = `${baseUrl.replace(/\/+$/, '')}/api/instance/${encodeURIComponent(id)}`;
      const res = await fetch(url);
      const text = await res.text();
      if (!res.ok) {
        setError(`接口返回 ${res.status}：${text.slice(0, 120)}`);
        setLoading(false);
        return;
      }
      setRaw(text);
    } catch {
      setError('请求失败：后端未启动或被跨域拦截。可把接口返回的 JSON 直接粘贴到下方。');
    } finally {
      setLoading(false);
    }
  };

  const statusLabel =
    (instance?.status ?? '').toUpperCase() === 'COMPLETED'
      ? '已完成'
      : (instance?.status ?? '').toUpperCase() === 'REJECTED'
        ? '已驳回'
        : (instance?.status ?? '').toUpperCase() === 'RUNNING'
          ? '进行中'
          : '未知';

  const currentNode =
    nodes.find((n) => n.id === instance?.currentNode)?.data.label ?? instance?.currentNode ?? '—';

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
              <i className="dot done" /> 已完成
              <i className="dot current" /> 进行中
              <i className="dot rejected" /> 已驳回
            </span>
          </div>
        )}

        <div className="progress-canvas">
          <ProgressCanvas nodes={nodes} edges={edges} instance={instance} />
        </div>

        <details className="progress-raw">
          <summary>手动粘贴实例 JSON（后端未连通时使用）</summary>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder='{"id":12,"status":"RUNNING","currentNode":"cs","tasks":[{"nodeId":"t1","status":"APPROVED"}]}'
            rows={4}
          />
        </details>
      </div>
    </div>
  );
}
