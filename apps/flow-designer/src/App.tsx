import { useEffect, useMemo, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import NodePanel from './components/NodePanel';
import FlowCanvas, { defaultNodes, defaultEdges } from './components/FlowCanvas';
import JsonPanel from './components/JsonPanel';
import NodeConfigPanel from './components/NodeConfigPanel';
import EdgeConfigPanel from './components/EdgeConfigPanel';
import ProgressModal from './components/ProgressModal';
import {
  toFlowDSL,
  validateFlowDSL,
  type FlowCanvasEdge,
  type FlowCanvasEdgeData,
  type FlowCanvasNode,
  type FlowCanvasNodeData,
  type FlowDSL,
  type FlowMeta,
} from './dsl';
import { getApiBase, getFormFields, persistRuntimeConfig } from './config';

export default function App() {
  // mount 时把 URL 里的 ?api / ?fields 写入 localStorage，后续刷新也能用上
  useEffect(() => {
    persistRuntimeConfig();
  }, []);

  const formFields = useMemo(getFormFields, []);
  const formFieldNames = useMemo(() => formFields.map((f) => f.name), [formFields]);
  const apiBase = useMemo(getApiBase, []);

  const [nodes, setNodes] = useState<FlowCanvasNode[]>(defaultNodes);
  const [edges, setEdges] = useState<FlowCanvasEdge[]>(defaultEdges);
  const [dsl, setDsl] = useState<FlowDSL | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [progressOpen, setProgressOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [meta, setMeta] = useState<FlowMeta>({
    id: 'flow_demo',
    name: '设备借用审批流程',
    version: 1,
  });
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const exportDSL = () => {
    const result = toFlowDSL(nodes, edges, meta);
    setDsl(result);
    setErrors(validateFlowDSL(result, formFieldNames));
  };

  /** 保存流程 DSL 到后端（POST ${apiBase}/api/flow-definitions） */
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
      const res = await fetch(`${apiBase}/api/flow-definitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dslResult),
      });
      if (!res.ok) {
        setSaveMsg(`保存失败：HTTP ${res.status}（后端 ${apiBase} 可能还没实现这个接口）`);
      } else {
        const body = await res.json().catch(() => ({}));
        setMeta((m) => ({
          ...m,
          version: (body.version ?? m.version) + (body.version ? 0 : 0),
        }));
        setSaveMsg(`保存成功 ✓（后端已收到 ${dslResult.id}，v${dslResult.version}）`);
      }
    } catch (e) {
      setSaveMsg(`保存失败：${e instanceof Error ? e.message : String(e)}（后端 ${apiBase} 未连通）`);
    } finally {
      setSaving(false);
      setDsl(dslResult);
      setErrors([]);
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
            流程设计器 · 于宏越 · 第 5 周（自动排版 / 小地图 / 流程进度）
          </span>
          <div className="app-actions">
            {saveMsg && (
              <span
                className="save-msg"
                style={{
                  color: saveMsg.startsWith('保存成功') ? '#389e0d' : '#d4380d',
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
            <button
              onClick={saveDSL}
              disabled={saving}
              title={`POST ${apiBase}/api/flow-definitions`}
            >
              {saving ? '保存中…' : '保存到后端'}
            </button>
            <button className="primary" onClick={exportDSL}>
              导出 DSL
            </button>
          </div>
        </header>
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
          <JsonPanel dsl={dsl} errors={errors} />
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
      </div>
    </ReactFlowProvider>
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
