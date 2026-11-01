import { useCallback, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import DesignerNode from './DesignerNode';
import { DND_MIME } from './NodePanel';
import {
  NODE_TYPE_META,
  type FlowCanvasNode,
  type FlowNodeType,
} from '../dsl';

const nodeTypes = { designer: DesignerNode };

/** 默认载入验收要求的最小链路：开始 → 审批 → 结束 */
const defaultNodes: FlowCanvasNode[] = [
  {
    id: 'start',
    type: 'designer',
    position: { x: 60, y: 140 },
    data: { nodeType: 'start', label: '开始' },
  },
  {
    id: 'n1',
    type: 'designer',
    position: { x: 300, y: 140 },
    data: { nodeType: 'userTask', label: '导师审批' },
  },
  {
    id: 'end',
    type: 'designer',
    position: { x: 560, y: 140 },
    data: { nodeType: 'end', label: '结束' },
  },
];

const defaultEdges: Edge[] = [
  { id: 'e-start-n1', source: 'start', target: 'n1' },
  { id: 'e-n1-end', source: 'n1', target: 'end' },
];

interface Props {
  nodes: FlowCanvasNode[];
  edges: Edge[];
  setNodes: React.Dispatch<React.SetStateAction<FlowCanvasNode[]>>;
  setEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
}

export default function FlowCanvas({ nodes, edges, setNodes, setEdges }: Props) {
  const { screenToFlowPosition } = useReactFlow();
  const idRef = useRef(2);

  const onNodesChange = useCallback(
    (changes: NodeChange<FlowCanvasNode>[]) =>
      setNodes((ns) => applyNodeChanges(changes, ns)),
    [setNodes],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) => setEdges((es) => applyEdgeChanges(changes, es)),
    [setEdges],
  );

  const onConnect = useCallback(
    (conn: Connection) => {
      if (conn.source === conn.target) return;
      setEdges((es) => {
        // 同一对节点之间不重复连线
        if (es.some((e) => e.source === conn.source && e.target === conn.target)) {
          return es;
        }
        return addEdge({ ...conn, id: `e-${conn.source}-${conn.target}` }, es);
      });
    },
    [setEdges],
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const nodeType = e.dataTransfer.getData(DND_MIME) as FlowNodeType;
      if (!nodeType) return;
      const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const id = `n${idRef.current++}`;
      setNodes((ns) =>
        ns.concat({
          id,
          type: 'designer',
          position,
          data: { nodeType, label: NODE_TYPE_META[nodeType].label },
        }),
      );
    },
    [screenToFlowPosition, setNodes],
  );

  return (
    <div className="flow-canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} />
        <Controls />
      </ReactFlow>
    </div>
  );
}

export { defaultNodes, defaultEdges };
