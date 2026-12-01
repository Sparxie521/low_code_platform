import { useState } from 'react';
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
import { FORM_FIELDS } from './data/orgMock';

interface BoundForm {
  name: string;
  fields: { name: string; label: string }[];
}

const starterNodes = defaultNodes
  .filter((node) => node.data.nodeType === 'start' || node.data.nodeType === 'end')
  .map((node, index) => ({ ...node, position: { x: 70 + index * 550, y: 220 } }));

export default function App() {
  const [nodes, setNodes] = useState<FlowCanvasNode[]>(starterNodes);
  const [edges, setEdges] = useState<FlowCanvasEdge[]>([]);
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [dsl, setDsl] = useState<FlowDSL | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [progressOpen, setProgressOpen] = useState(false);
  const [form, setForm] = useState<BoundForm>();
  const [name, setName] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [publishing, setPublishing] = useState(false);
  const fields = form?.fields ?? FORM_FIELDS;
  const currentFlow = () => ({ ...toFlowDSL(nodes, edges), name: name.trim() || '未命名流程' });

  const resetCanvas = (sample: boolean) => {
    setNodes(sample ? defaultNodes : starterNodes);
    setEdges(sample ? defaultEdges : []);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setDsl(null);
    setNotice(undefined);
    setCanvasRevision((value) => value + 1);
  };

  const exportDSL = () => {
    const result = currentFlow();
    setDsl(result);
    setErrors(
      validateFlowDSL(
        result,
        fields.map((field) => field.name),
      ),
    );
  };

  const bindForm = async (file: File) => {
    try {
      const input = JSON.parse((await file.text()).replace(/^\uFEFF/, '')) as BoundForm;
      if (
        !input ||
        typeof input.name !== 'string' ||
        !Array.isArray(input.fields) ||
        !input.fields.length ||
        !input.fields.every(
          (field) => field && typeof field.name === 'string' && typeof field.label === 'string',
        )
      ) {
        throw new Error('无效表单');
      }
      setForm(input);
      setName((previous) => previous || input.name);
      setNotice(undefined);
    } catch {
      setNotice({ text: '无法绑定表单，请选择从表单设计器下载的有效 JSON', error: true });
    }
  };

  const publish = async () => {
    setNotice(undefined);
    setPublishing(true);
    try {
      const response = await fetch('/api/published-apps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), form, flow: currentFlow() }),
      });
      const result = (await response.json()) as { name?: string; message?: string };
      if (!response.ok) throw new Error(result.message || '应用发布失败');
      setNotice({ text: `「${result.name}」已发布，可到表单工作台的「申请与审批」发起申请。` });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : '应用发布失败', error: true });
    } finally {
      setPublishing(false);
    }
  };

  /** 配置面板修改节点 data（审批人 / 会签 / 驳回 / 字段权限 / 名称） */
  const updateNodeData = (id: string, patch: Partial<FlowCanvasNodeData>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  };

  /** 连线配置修改：条件 / 默认分支 / 规则 */
  const updateEdgeData = (id: string, patch: Partial<FlowCanvasEdgeData>) => {
    setEdges((es) =>
      es.map((e) => (e.id === id ? { ...e, data: { ...(e.data ?? {}), ...patch } } : e)),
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
  const gatewayOuts = selectedEdge ? edges.filter((e) => e.source === selectedEdge.source) : [];
  const edgePriority =
    selectedEdge == null ? 0 : gatewayOuts.findIndex((e) => e.id === selectedEdge.id) + 1;

  return (
    <ReactFlowProvider>
      <div className="app">
        <header className="app-header">
          <span className="app-title">流程设计器</span>
          <div className="app-actions">
            <button onClick={() => resetCanvas(false)}>新建流程</button>
            <button onClick={() => resetCanvas(true)}>加载示例</button>
            <button onClick={() => setProgressOpen(true)}>流程进度</button>
            <button className="primary" onClick={exportDSL}>
              导出 DSL
            </button>
          </div>
        </header>
        <section className="publish-bar" aria-label="发布应用">
          <label>
            应用名称 <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            绑定表单
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void bindForm(file);
              }}
            />
          </label>
          {form && <span>已绑定 {form.name}</span>}
          <button
            className="primary"
            disabled={publishing || !form || !name.trim()}
            onClick={() => void publish()}
          >
            {publishing ? '发布中…' : '发布应用'}
          </button>
          {notice && <span role={notice.error ? 'alert' : 'status'}>{notice.text}</span>}
        </section>
        <div className="app-body">
          <NodePanel />
          <FlowCanvas
            key={canvasRevision}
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
              formFields={fields}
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
              formFields={fields}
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
          <ProgressModal nodes={nodes} edges={edges} onClose={() => setProgressOpen(false)} />
        )}
      </div>
    </ReactFlowProvider>
  );
}
