import { useState } from 'react';
import { ReactFlowProvider, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import NodePanel from './components/NodePanel';
import FlowCanvas, { defaultNodes, defaultEdges } from './components/FlowCanvas';
import JsonPanel from './components/JsonPanel';
import { toFlowDSL, validateFlowDSL, type FlowCanvasNode, type FlowDSL } from './dsl';

export default function App() {
  const [nodes, setNodes] = useState<FlowCanvasNode[]>(defaultNodes);
  const [edges, setEdges] = useState<Edge[]>(defaultEdges);
  const [dsl, setDsl] = useState<FlowDSL | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const exportDSL = () => {
    const result = toFlowDSL(nodes, edges);
    setDsl(result);
    setErrors(validateFlowDSL(result));
  };

  return (
    <ReactFlowProvider>
      <div className="app">
        <header className="app-header">
          <span className="app-title">流程设计器原型 · 于宏越 · 第 2 周</span>
          <button className="primary" onClick={exportDSL}>
            导出 DSL
          </button>
        </header>
        <div className="app-body">
          <NodePanel />
          <FlowCanvas
            nodes={nodes}
            edges={edges}
            setNodes={setNodes}
            setEdges={setEdges}
          />
          <JsonPanel dsl={dsl} errors={errors} />
        </div>
      </div>
    </ReactFlowProvider>
  );
}
