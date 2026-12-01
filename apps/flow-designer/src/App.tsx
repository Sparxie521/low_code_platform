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

  const exportDSL = () => {
    const result = toFlowDSL(nodes, edges);
    setDsl(result);
    setErrors(validateFlowDSL(result, formFieldNames));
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
            <button onClick={() => setProgressOpen(true)}>流程进度</button>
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
      </div>
    </ReactFlowProvider>
  );
}
