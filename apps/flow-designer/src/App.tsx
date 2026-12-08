import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import NodePanel from './components/NodePanel';
import FlowCanvas, { defaultNodes, defaultEdges } from './components/FlowCanvas';
import JsonPanel from './components/JsonPanel';
import NodeConfigPanel from './components/NodeConfigPanel';
import EdgeConfigPanel from './components/EdgeConfigPanel';
import ProgressModal from './components/ProgressModal';
import DebugModal from './components/DebugModal';
import { autoLayout } from './layout';
import {
  fromFlowDSL,
  toFlowDSL,
  validateFlowDSL,
  type FlowCanvasEdge,
  type FlowCanvasEdgeData,
  type FlowCanvasNode,
  type FlowCanvasNodeData,
  type FlowDSL,
  type FlowMeta,
} from './dsl';
import {
  clearDraft,
  getApiBase,
  getFormFields,
  initRuntimeConfigBridge,
  loadDraft,
  onRuntimeConfigChange,
  persistRuntimeConfig,
  saveDraft,
} from './config';
import type { FormField } from './data/orgMock';
import { ApiClientError, requestJSON } from './api/errors';

/** 统一错误展示：契约错误带 code / requestId / Retry-After */
function describeError(error: unknown): string {
  if (error instanceof ApiClientError) return error.toDisplay();
  return error instanceof Error ? error.message : String(error);
}

/**
 * PUT 覆盖保存 + 409 精确恢复。
 *
 * 后端两种 409 都是 VERSION_CONFLICT，只看 code 会误判，必须按 details[0].field 分流：
 *   - baseRevision：版本过期（别人先保存了）→ GET 最新 revision 后用新值重试一轮；
 *   - clientMutationId：同一幂等键配了不同请求体，不是版本问题 → 不自动重试
 *     （第二轮还是 409），提示用户重新保存以生成新幂等键。
 */
type FlowDefResp = { id?: number; revision?: number; version?: number };

async function putFlowDef(
  apiBase: string,
  flowDefId: number,
  baseRevision: number,
  dsl: FlowDSL,
  saveRevision: (rev: number) => void,
): Promise<FlowDefResp> {
  const url = `${apiBase}/api/flow-definitions/${flowDefId}`;
  try {
    return await requestJSON<FlowDefResp>(url, {
      method: 'PUT',
      body: { baseRevision, ...dsl },
    });
  } catch (err) {
    if (!(err instanceof ApiClientError) || err.code !== 'VERSION_CONFLICT' || err.status !== 409) {
      throw err;
    }

    const conflictField = err.details[0]?.field?.toLowerCase();

    // 幂等键冲突：请求体变了但复用了旧 key，重试也是 409，直接提示
    if (conflictField === 'clientmutationid') {
      throw new ApiClientError({
        code: err.code,
        status: err.status,
        message: `${err.message}（同一幂等键提交了不同请求体，请重新保存以生成新幂等键）`,
        details: err.details,
        requestId: err.requestId,
        retryAfter: err.retryAfter,
      });
    }

    // 只有明确是 baseRevision 冲突才自动恢复，其他未知 409 保守起见直接抛
    if (conflictField !== 'baserevision') {
      throw err;
    }

    // 乐观锁冲突：GET 最新 revision → 用新值再 PUT 一次
    const latest = await requestJSON<{ revision?: number }>(url, { method: 'GET' });
    const newRev = typeof latest.revision === 'number' ? latest.revision : baseRevision + 1;
    saveRevision(newRev);
    return requestJSON<FlowDefResp>(url, {
      method: 'PUT',
      body: { baseRevision: newRev, ...dsl },
    });
  }
}

export default function App() {
  const [formFields, setFormFields] = useState<FormField[]>(getFormFields);
  const [apiBase, setApiBase] = useState<string>(getApiBase);

  // mount 时把 URL 里的 ?api / ?fields 写入 localStorage；
  // 同时挂 postMessage 桥接，主应用推送新配置后立即刷新字段列表
  useEffect(() => {
    persistRuntimeConfig();
    setFormFields(getFormFields());
    setApiBase(getApiBase());

    const offBridge = initRuntimeConfigBridge();
    const offConfig = onRuntimeConfigChange(() => {
      setFormFields(getFormFields());
      setApiBase(getApiBase());
    });

    return () => {
      offBridge();
      offConfig();
    };
  }, []);

  const formFieldNames = useMemo(() => formFields.map((f) => f.name), [formFields]);
  // 本地草稿（刷新 / 重开浏览器后恢复上次编辑）
  const initialDraft = useMemo(loadDraft, []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nodes, setNodes] = useState<FlowCanvasNode[]>(initialDraft?.nodes ?? defaultNodes);
  const [edges, setEdges] = useState<FlowCanvasEdge[]>(initialDraft?.edges ?? defaultEdges);
  const [dsl, setDsl] = useState<FlowDSL | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [progressOpen, setProgressOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [meta, setMeta] = useState<FlowMeta>(
    initialDraft?.meta ?? {
      id: 'flow_demo',
      name: '设备借用审批流程',
      version: 1,
    },
  );
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [restoredAt, setRestoredAt] = useState<string | null>(
    initialDraft?.savedAt ?? null,
  );
  /**
   * 后端返回的数字主键（数据库 id），与 DSL 里的字符串 id 无关。
   * 首次保存走 POST → 后端创建 → 拿到数字 id → 缓存下来。
   * 后续保存/发布走 PUT /api/flow-definitions/:数字id 做覆盖。
   */
  const [savedFlowDefId, setSavedFlowDefId] = useState<number | null>(null);
  /** 后端返回的 revision，乐观锁。每次 PUT 必须带 baseRevision 等于当前值。 */
  const [savedRevision, setSavedRevision] = useState<number>(0);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishErrors, setPublishErrors] = useState<string[]>([]);
  const [debugOpen, setDebugOpen] = useState(false);

  // 画布每次变更后节流写入本地草稿，刷新可继续编辑
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft({ nodes, edges, meta }), 600);
    return () => window.clearTimeout(timer);
  }, [nodes, edges, meta]);

  const exportDSL = () => {
    const result = toFlowDSL(nodes, edges, meta);
    setDsl(result);
    setErrors(validateFlowDSL(result, formFieldNames));
  };

  /**
   * 保存流程 DSL 到后端。
   * 首次保存（savedFlowDefId 为 null）走 POST /api/flow-definitions，
   * 后端返回数字主键 + revision，缓存到本地；
   * 后续保存走 PUT /api/flow-definitions/:数字id，带 baseRevision 做乐观锁，
   * 遇到 409 VERSION_CONFLICT 自动 GET 最新 revision 再 PUT 一次。
   *
   * 馨悦后端约定：POST 每次新建新记录，PUT 才是覆盖；version 以返回的 revision 为准。
   */
  const saveDSL = async () => {
    const dslResult = toFlowDSL(nodes, edges, meta);
    const errs = validateFlowDSL(dslResult, formFieldNames);
    if (errs.length > 0) {
      setErrors(errs);
      setDsl(dslResult);
      setSaveMsg('DSL 有校验错误，已在下方 JSON 面板显示');
      return;
    }
    setSaving(true);
    setSaveMsg(null);
    try {
      let body: FlowDefResp;
      if (savedFlowDefId === null) {
        // 首次保存：POST 新建
        body = await requestJSON<FlowDefResp>(`${apiBase}/api/flow-definitions`, {
          method: 'POST',
          body: dslResult,
        });
      } else {
        // 覆盖保存：PUT + baseRevision 乐观锁 + 409 自动 refresh-retry
        body = await putFlowDef(
          apiBase,
          savedFlowDefId,
          savedRevision,
          dslResult,
          setSavedRevision,
        );
      }
      const newId = typeof body.id === 'number' ? body.id : savedFlowDefId;
      const newRev = typeof body.revision === 'number' ? body.revision : savedRevision + 1;
      const newVersion = Number(body.version ?? newRev);
      if (typeof newId === 'number') setSavedFlowDefId(newId);
      setSavedRevision(newRev);
      setMeta((m) => ({ ...m, version: newVersion }));
      setSaveMsg(`保存成功 ✓（${dslResult.id} v${newVersion}）`);
    } catch (e) {
      setSaveMsg(`保存失败：${describeError(e)}`);
    } finally {
      setSaving(false);
      setDsl(dslResult);
      setErrors([]);
    }
  };

  /** 发布前检查：汇总全部阻断项，有阻断项不允许发布 */
  const openPublishCheck = () => {
    const result = toFlowDSL(nodes, edges, meta);
    const errs = validateFlowDSL(result, formFieldNames);
    setDsl(result);
    setErrors(errs);
    setPublishErrors(errs);
    setPublishOpen(true);
  };

  /**
   * 确认发布：校验通过后版本号 +1。
   * 首次保存时 POST 新建；已有数字 id 时 PUT 覆盖，带 baseRevision 乐观锁
   * + 409 自动 refresh-retry。
   * 馨悦说 /api/publish 仍要显式传 formId，设计器端暂只做 DSL 覆盖保存，
   * 发布动作由主应用在拿到 formId 后触发。
   */
  const publish = async () => {
    const next = toFlowDSL(nodes, edges, { ...meta, version: meta.version + 1 });
    const errs = validateFlowDSL(next, formFieldNames);
    if (errs.length > 0) {
      setPublishErrors(errs);
      return;
    }
    setSaving(true);
    try {
      let resp: FlowDefResp;
      if (savedFlowDefId === null) {
        resp = await requestJSON<FlowDefResp>(`${apiBase}/api/flow-definitions`, {
          method: 'POST',
          body: next,
        });
      } else {
        resp = await putFlowDef(
          apiBase,
          savedFlowDefId,
          savedRevision,
          next,
          setSavedRevision,
        );
      }
      const newId = typeof resp.id === 'number' ? resp.id : savedFlowDefId;
      const newRev = typeof resp.revision === 'number' ? resp.revision : savedRevision + 1;
      const newVersion = Number(resp.version ?? newRev);
      if (typeof newId === 'number') setSavedFlowDefId(newId);
      setSavedRevision(newRev);
      setMeta((m) => ({ ...m, version: newVersion }));
      setSaveMsg(`流程定义 v${newVersion} 已保存，应用待发布`);
      setPublishOpen(false);
    } catch (e) {
      setSaveMsg(`发布失败：${describeError(e)}`);
    } finally {
      setSaving(false);
    }
  };

  /** 草稿重开：导入之前导出的 FlowDSL 文件 */
  const handleImportFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as FlowDSL;
      if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        throw new Error('不是合法的 FlowDSL 文件（缺少 nodes / edges）');
      }
      const next = fromFlowDSL(parsed);
      const normalized = toFlowDSL(next.nodes, next.edges, next.meta);
      const problems = validateFlowDSL(normalized, formFieldNames);
      if (problems.length) throw new Error(problems.join('；'));
      setNodes(autoLayout(next.nodes, next.edges));
      setEdges(next.edges);
      setMeta(next.meta);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDsl(normalized);
      setErrors([]);
      setSaveMsg(`已导入 ${parsed.name || parsed.id}（v${parsed.version}）`);
      // 新 DSL 对应后端新记录，清掉上一份的数据库 id / revision，下次保存走 POST 新建
      setSavedFlowDefId(null);
      setSavedRevision(0);
    } catch (e) {
      setSaveMsg(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** 清空草稿，回到空白画布 */
  const resetToBlank = () => {
    clearDraft();
    setNodes(defaultNodes);
    setEdges(defaultEdges);
    setDsl(null);
    setErrors([]);
    setRestoredAt(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    // 空白画布未绑定任何后端记录，下次保存走 POST 新建
    setSavedFlowDefId(null);
    setSavedRevision(0);
    setSaveMsg('已清空草稿');
  };

  /** 源码 → 画布：解析失败时保留原画布，只返回错误提示 */
  const applySource = (text: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(text) as FlowDSL;
      if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        return { ok: false, message: 'DSL 缺少 nodes / edges' };
      }
      const next = fromFlowDSL(parsed);
      const normalized = toFlowDSL(next.nodes, next.edges, next.meta);
      const problems = validateFlowDSL(normalized, formFieldNames);
      if (problems.length) throw new Error(problems.join('；'));
      setNodes(autoLayout(next.nodes, next.edges));
      setEdges(next.edges);
      setMeta(next.meta);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDsl(normalized);
      setErrors([]);
      return { ok: true, message: '已应用到画布' };
    } catch (e) {
      return { ok: false, message: `解析失败：${e instanceof Error ? e.message : String(e)}` };
    }
  };

  /** 配置面板修改节点 data（审批人 / 会签 / 驳回 / 字段权限 / 名称） */
  const updateNodeData = (id: string, patch: Partial<FlowCanvasNodeData>) => {
    setNodes((ns) =>
      ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)),
    );
  };

  /** 连线配置修改：条件 / 默认分支 / 规则 */
  const updateEdgeData = (id: string, patch: Partial<FlowCanvasEdgeData>) => {
    setEdges((es) =>
      es.map((e) =>
        e.id === id ? { ...e, data: { ...(e.data ?? {}), ...patch } } : e,
      ),
    );
  };

  const deleteEdge = (id: string) => {
    setEdges((es) => es.filter((e) => e.id !== id));
    setSelectedEdgeId(null);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;
  // 键盘删除节点/连线后，选中态可能残留，用实际存在的对象兜底
  const activeNodeId = selectedNode?.id ?? null;
  const activeEdgeId = selectedEdge?.id ?? null;
  const edgeSource = selectedEdge
    ? (nodes.find((n) => n.id === selectedEdge.source) ?? null)
    : null;
  const edgeTarget = selectedEdge
    ? (nodes.find((n) => n.id === selectedEdge.target) ?? null)
    : null;
  const gatewayOuts = selectedEdge
    ? edges.filter((e) => e.source === selectedEdge.source)
    : [];
  const edgePriority =
    selectedEdge == null
      ? 0
      : gatewayOuts.findIndex((e) => e.id === selectedEdge.id) + 1;

  return (
    <ReactFlowProvider>
      <div className="app">
        <header className="app-header">
          <span className="app-title">
            流程设计器
          </span>
          <div className="app-actions">
            {saveMsg && (
              <span
                className="save-msg"
                style={{
                  color:
                    saveMsg.startsWith('保存成功') || saveMsg.startsWith('流程定义 v')
                      ? '#389e0d'
                      : '#d4380d',
                  fontSize: 12,
                  marginRight: 8,
                }}
              >
                {saveMsg}
              </span>
            )}
            <button onClick={() => setMetaOpen(true)} title="编辑流程 id / 名称 / 版本">
              流程信息
            </button>
            <button onClick={() => setProgressOpen(true)}>流程进度</button>
            <button onClick={() => setDebugOpen(true)} title="调后端真实引擎单步执行，可换身份看令牌与变量">
              单步调试
            </button>
            <button onClick={() => fileInputRef.current?.click()} title="导入之前导出的 FlowDSL 文件">
              导入 DSL
            </button>
            <button
              onClick={saveDSL}
              disabled={saving}
              title={`POST ${apiBase}/api/flow-definitions`}
            >
              {saving ? '保存中…' : '保存到后端'}
            </button>
            <button onClick={openPublishCheck} title="发布前检查：阻断项全部通过才允许发布">
              发布
            </button>
            <button className="primary" onClick={exportDSL}>
              导出 DSL
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />
        </header>
        {restoredAt && (
          <div className="draft-banner">
            <span>已恢复上次草稿编辑（{new Date(restoredAt).toLocaleString()}）</span>
            <button onClick={resetToBlank}>清空草稿</button>
          </div>
        )}
        <div className="app-body">
          <NodePanel />
          <FlowCanvas
            nodes={nodes}
            edges={edges}
            selectedNodeId={activeNodeId}
            selectedEdgeId={activeEdgeId}
            onSelectNode={setSelectedNodeId}
            onSelectEdge={setSelectedEdgeId}
            setNodes={setNodes}
            setEdges={setEdges}
          />
          {selectedNode && (
            <NodeConfigPanel
              key={selectedNode.id}
              node={selectedNode}
              nodes={nodes}
              edges={edges}
              onChange={updateNodeData}
              onClose={() => setSelectedNodeId(null)}
            />
          )}
          {selectedEdge && edgeSource && edgeTarget && (
            <EdgeConfigPanel
              key={selectedEdge.id}
              edge={selectedEdge}
              sourceNode={edgeSource}
              targetNode={edgeTarget}
              priority={edgePriority}
              total={gatewayOuts.length}
              onChange={updateEdgeData}
              onDelete={deleteEdge}
              onClose={() => setSelectedEdgeId(null)}
            />
          )}
          <JsonPanel dsl={dsl} errors={errors} onApply={applySource} />
        </div>
        {progressOpen && (
          <ProgressModal
            nodes={nodes}
            edges={edges}
            apiBase={apiBase}
            onClose={() => setProgressOpen(false)}
          />
        )}
        {metaOpen && (
          <MetaModal
            meta={meta}
            onChange={setMeta}
            onClose={() => setMetaOpen(false)}
          />
        )}
        {debugOpen && (
          <DebugModal
            nodes={nodes}
            edges={edges}
            meta={meta}
            apiBase={apiBase}
            onClose={() => setDebugOpen(false)}
          />
        )}
        {publishOpen && (
          <PublishModal
            errors={publishErrors}
            meta={meta}
            saving={saving}
            onPublish={publish}
            onClose={() => setPublishOpen(false)}
          />
        )}
      </div>
    </ReactFlowProvider>
  );
}

/** 发布前检查弹窗：阻断项不通过就不允许发布 */
function PublishModal({
  errors,
  meta,
  saving,
  onPublish,
  onClose,
}: {
  errors: string[];
  meta: FlowMeta;
  saving: boolean;
  onPublish: () => void;
  onClose: () => void;
}) {
  const blocked = errors.length > 0;

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal"
        style={{ width: 520, padding: '18px 20px', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">发布前检查</span>
          <button onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div style={{ fontSize: 13, color: '#555' }}>
          {meta.name}（{meta.id}） 当前 v{meta.version}，发布后版本号将变为 v{meta.version + 1}
        </div>

        {blocked ? (
          <>
            <div style={{ color: '#d4380d', fontSize: 13, fontWeight: 600 }}>
              存在 {errors.length} 个阻断项，无法发布：
            </div>
            <ul className="error-list" style={{ maxHeight: 240, overflow: 'auto' }}>
              {errors.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </>
        ) : (
          <div style={{ color: '#389e0d', fontSize: 13, fontWeight: 600 }}>
            基础检查全部通过，可以发布。
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose}>取消</button>
          <button className="primary" onClick={onPublish} disabled={blocked || saving}>
            {saving ? '发布中…' : '确认发布'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 流程元信息编辑弹窗：id / 名称 / 版本 */
function MetaModal({
  meta,
  onChange,
  onClose,
}: {
  meta: FlowMeta;
  onChange: (m: FlowMeta) => void;
  onClose: () => void;
}) {
  const update = (patch: Partial<FlowMeta>) => onChange({ ...meta, ...patch });

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal"
        style={{ width: 420, padding: '18px 20px', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">流程信息</span>
          <button onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>流程 ID</span>
          <input
            value={meta.id}
            onChange={(e) => update({ id: e.target.value })}
            placeholder="flow_demo"
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>流程名称</span>
          <input
            value={meta.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="设备借用审批流程"
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>版本号</span>
          <input
            type="number"
            min={1}
            value={meta.version}
            onChange={(e) => update({ version: Math.max(1, Number(e.target.value) || 1) })}
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}
