import { useMemo, useState } from 'react';

import { ApiClientError, requestJSON } from '../api/errors';
import { toFlowDSL, type FlowCanvasEdge, type FlowCanvasNode, type FlowMeta } from '../dsl';
import { USERS } from '../data/orgMock';
import { getUserId } from '../config';

/**
 * 流程单步调试：直接调后端真实引擎，不在前端复制一套流转逻辑。
 *
 * 调试能力（对应分工表 P1）：
 * - 换身份：从当前待办的实际审批人里选，或手动填账号
 * - 看令牌：列出当前待办任务 id（令牌）与所属节点
 * - 看变量：展示发起时的 formData
 * - 单步：同意 / 驳回 / 弃权，每步后刷新实例状态
 */

interface DebugTask {
  id: string;
  nodeId: string;
  nodeName: string;
  assignee: string;
  status: string;
  batch?: number;
}

interface DebugInstance {
  id: number;
  status: string;
  currentNodeId?: string | null;
  tasks?: DebugTask[];
  formData?: Record<string, unknown>;
  ccRecords?: { nodeName: string; recipients: string[] }[];
  logs?: { nodeName: string; action: string; actor: string; comment?: string }[];
}

interface Props {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  meta: FlowMeta;
  apiBase: string;
  onClose: () => void;
}

export default function DebugModal({ nodes, edges, meta, apiBase, onClose }: Props) {
  const [baseUrl, setBaseUrl] = useState(apiBase);
  const [formRaw, setFormRaw] = useState('{\n  "days": 10,\n  "value": 60000\n}');
  const [actor, setActor] = useState(getUserId);
  const [tokenId, setTokenId] = useState('');
  const [comment, setComment] = useState('');
  const [instance, setInstance] = useState<DebugInstance | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const pending = useMemo(
    () => (instance?.tasks ?? []).filter((task) => task.status === 'PENDING'),
    [instance],
  );

  const users = useMemo(() => {
    const fromTasks = pending.map((task) => task.assignee);
    return [...new Set([...fromTasks, ...USERS.map((u) => u.id)])];
  }, [pending]);

  const describe = (e: unknown) =>
    e instanceof ApiClientError ? e.toDisplay() : e instanceof Error ? e.message : String(e);

  const focusToken = (next: DebugInstance) => {
    const first = (next.tasks ?? []).find((task) => task.status === 'PENDING');
    setTokenId(first?.id ?? '');
    if (first) setActor(first.assignee);
  };

  const base = () => baseUrl.replace(/\/+$/, '');

  const loadInstance = async (id: number): Promise<DebugInstance> => {
    const detail = await requestJSON<{
      instance: {
        id: number;
        status: string;
        currentNode?: string;
        formSnapshot?: Record<string, unknown>;
      };
      tasks: Array<{
        id: number;
        nodeId: string;
        assignee: string;
        status: string;
        batch?: number;
      }>;
    }>(`${base()}/api/instances/${id}`);
    const names = new Map(nodes.map((node) => [node.id, node.data.label]));
    return {
      id: detail.instance.id,
      status: detail.instance.status,
      currentNodeId: detail.instance.currentNode,
      formData: detail.instance.formSnapshot ?? {},
      tasks: detail.tasks.map((task) => ({
        ...task,
        id: String(task.id),
        nodeName: names.get(task.nodeId) ?? task.nodeId,
      })),
    };
  };

  const start = async () => {
    setLoading(true);
    setError('');
    try {
      let formData: Record<string, unknown>;
      try {
        formData = JSON.parse(formRaw) as Record<string, unknown>;
      } catch {
        throw new Error('变量 JSON 解析失败');
      }
      const flow = toFlowDSL(nodes, edges, meta);
      // 每次使用独立的流程草稿，避免调试时覆盖当前正在编辑或已发布的流程定义。
      const saved = await requestJSON<{ id: number }>(`${base()}/api/flow-definitions`, {
        method: 'POST',
        body: flow,
      });
      const created = await requestJSON<{ id: number }>(`${base()}/api/instances`, {
        method: 'POST',
        body: {
          flowDefId: saved.id,
          actorId: actor,
          formData,
        },
      });
      const detail = await loadInstance(created.id);
      setInstance(detail);
      focusToken(detail);
    } catch (e) {
      setError(describe(e));
    } finally {
      setLoading(false);
    }
  };

  const step = async (action: 'approve' | 'reject' | 'abstain') => {
    if (!instance || !tokenId) {
      setError('请先选择要执行的令牌');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await requestJSON(`${base()}/api/tasks/${encodeURIComponent(tokenId)}/act`, {
        method: 'POST',
        body: { actorId: actor, action, comment: comment || undefined },
      });
      const next = await loadInstance(instance.id);
      setInstance(next);
      focusToken(next);
      setComment('');
    } catch (e) {
      setError(describe(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal modal-progress"
        style={{ width: 760, maxHeight: '86vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">单步调试</span>
          <button onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="progress-toolbar">
          <input
            className="progress-input"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="后端地址"
          />
          <select value={actor} onChange={(e) => setActor(e.target.value)}>
            {users.map((id) => (
              <option key={id} value={id}>
                {USERS.find((u) => u.id === id)?.name ?? id}（{id}）
              </option>
            ))}
          </select>
          <button className="primary" onClick={start} disabled={loading}>
            {loading ? '执行中…' : instance ? '重新发起调试' : '发起调试'}
          </button>
        </div>

        {error && <div className="progress-error">{error}</div>}

        <p className="progress-error">
          当前 MySQL 接口会创建真实实例和待办。请连接测试库进行单步调试。
        </p>

        <label className="config-field">
          <span className="config-label">表单变量（formData，JSON）</span>
          <textarea
            value={formRaw}
            onChange={(e) => setFormRaw(e.target.value)}
            rows={4}
            style={{ fontFamily: 'Consolas, Monaco, monospace', fontSize: 12 }}
          />
        </label>

        {instance && (
          <>
            <div className="progress-summary">
              <span>
                实例 {instance.id} · {instance.status}
              </span>
              <span>
                当前节点：<strong>{instance.currentNodeId ?? '—'}</strong>
              </span>
              <span>
                待办令牌：<strong>{pending.length}</strong> 个
              </span>
            </div>

            <div className="config-section-title">令牌（当前待办）</div>
            {pending.length === 0 ? (
              <div className="progress-records-empty">没有待处理令牌（流程可能已结束）</div>
            ) : (
              <div className="cs-assignee-list">
                {pending.map((task) => (
                  <label key={task.id} className="assignee-source">
                    <input
                      type="radio"
                      name="debug-token"
                      checked={tokenId === task.id}
                      onChange={() => {
                        setTokenId(task.id);
                        setActor(task.assignee);
                      }}
                    />
                    <span className="assignee-source-label">
                      {task.nodeName} · {task.assignee}
                    </span>
                    <span className="assignee-source-hint">
                      {task.id}
                      {task.batch ? ` · 第 ${task.batch} 批` : ''}
                    </span>
                  </label>
                ))}
              </div>
            )}

            <div className="config-section-title">变量</div>
            <pre className="json-view" style={{ maxHeight: 160 }}>
              {JSON.stringify(instance.formData ?? {}, null, 2)}
            </pre>

            {instance.ccRecords && instance.ccRecords.length > 0 && (
              <>
                <div className="config-section-title">抄送记录</div>
                <ul className="error-list">
                  {instance.ccRecords.map((cc, i) => (
                    <li key={`${cc.nodeName}-${i}`}>
                      {cc.nodeName} → {cc.recipients.join('、') || '无抄送对象'}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <label className="config-field">
              <span className="config-label">审批意见</span>
              <input value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => step('abstain')} disabled={loading || !tokenId}>
                弃权
              </button>
              <button onClick={() => step('reject')} disabled={loading || !tokenId}>
                驳回
              </button>
              <button
                className="primary"
                onClick={() => step('approve')}
                disabled={loading || !tokenId}
              >
                同意（单步）
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
