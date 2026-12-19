import { useCallback, useEffect, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Panel,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import DesignerNode from './DesignerNode';
import { DND_MIME } from './NodePanel';
import { autoLayout } from '../layout';
import {
  NODE_TYPE_META,
  type FlowCanvasEdge,
  type FlowCanvasNode,
  type FlowCanvasNodeData,
  type FlowNodeType,
} from '../dsl';

const nodeTypes = { designer: DesignerNode };

export interface FlowCanvasFocusTarget {
  kind: 'node' | 'edge';
  id: string;
  requestId: number;
}

/**
 * 验收场景链路（需求规格说明书 4.6）：
 * 开始 → 导师审批 → 价值排他网关
 *   ├─ value > 50000 → 院系领导审批 → 天数网关
 *   └─ 默认分支 → 天数网关
 * 天数网关
 *   ├─ days > 7 → 抄送实验中心主任 → 管理员与设备负责人会签
 *   └─ 默认分支 → 管理员与设备负责人会签
 * 会签（两人全票通过）→ 结束
 */
/** 空白画布默认：只有开始和结束节点，用户自己拖中间节点、自己连线 */
const defaultNodes: FlowCanvasNode[] = [
  {
    id: 'start',
    type: 'designer',
    position: { x: 80, y: 220 },
    data: { nodeType: 'start', label: '开始' },
  },
  {
    id: 'end',
    type: 'designer',
    position: { x: 680, y: 220 },
    data: { nodeType: 'end', label: '结束' },
  },
];

const defaultEdges: FlowCanvasEdge[] = [];

interface Props {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  focusTarget: FlowCanvasFocusTarget | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  setNodes: React.Dispatch<React.SetStateAction<FlowCanvasNode[]>>;
  setEdges: React.Dispatch<React.SetStateAction<FlowCanvasEdge[]>>;
}

export default function FlowCanvas({
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  focusTarget,
  onSelectNode,
  onSelectEdge,
  setNodes,
  setEdges,
}: Props) {
  const { screenToFlowPosition, fitView, setCenter } = useReactFlow();
  const idRef = useRef(2);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  useEffect(() => {
    if (!focusTarget) return;
    const currentNodes = nodesRef.current;
    if (focusTarget.kind === 'node') {
      const node = currentNodes.find((candidate) => candidate.id === focusTarget.id);
      if (node) {
        setCenter(node.position.x + 70, node.position.y + 32, { zoom: 1.15, duration: 350 });
      }
      return;
    }
    const edge = edgesRef.current.find((candidate) => candidate.id === focusTarget.id);
    const source = currentNodes.find((candidate) => candidate.id === edge?.source);
    const target = currentNodes.find((candidate) => candidate.id === edge?.target);
    if (source && target) {
      setCenter(
        (source.position.x + target.position.x) / 2 + 70,
        (source.position.y + target.position.y) / 2 + 32,
        { zoom: 1.05, duration: 350 },
      );
    }
  }, [focusTarget, setCenter]);

  /** 一键自动排版：按层级从左到右重排，并回到合适视野 */
  const handleAutoLayout = useCallback(() => {
    setNodes((ns) => autoLayout(ns, edges));
    window.setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 60);
  }, [edges, setNodes, fitView]);

  const onNodesChange = useCallback(
    (changes: NodeChange<FlowCanvasNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [setNodes],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<FlowCanvasEdge>[]) => setEdges((es) => applyEdgeChanges(changes, es)),
    [setEdges],
  );

  const onConnect = useCallback(
    (conn: Connection) => {
      if (conn.source === conn.target) return;
      setEdges((es) => {
        if (es.some((e) => e.source === conn.source && e.target === conn.target)) {
          return es;
        }
        return addEdge(
          {
            ...conn,
            id: `e-${conn.source}-${conn.target}`,
            data: { mode: 'rule' },
          },
          es,
        );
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
      const data: FlowCanvasNodeData = {
        nodeType,
        label: NODE_TYPE_META[nodeType].label,
      };
      // 新节点直接带默认配置，减少空配置导致的校验失败
      if (nodeType === 'userTask') {
        data.reject = { enabled: true, target: 'initiator' };
      }
      if (nodeType === 'countersign') {
        data.countersign = {
          assignees: [],
          policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
        };
      }
      if (nodeType === 'cc') {
        data.ccTo = [];
      }
      setNodes((ns) =>
        ns.concat({
          id,
          type: 'designer',
          position,
          data,
        }),
      );
    },
    [screenToFlowPosition, setNodes],
  );

  // 连线展示：条件分支显示表达式，默认分支虚线 + “默认分支”标签
  const renderedEdges = edges.map((e) => {
    const condition = e.data?.condition?.trim();
    const isDefault = Boolean(e.data?.isDefault);
    const label = isDefault ? '默认分支' : condition || undefined;
    const color = isDefault ? '#d46b08' : condition ? '#531dab' : '#8c8c8c';
    const selected = e.id === selectedEdgeId;

    return {
      ...e,
      selected,
      label,
      labelStyle: { fontSize: 11, color, fontWeight: 600 },
      labelBgStyle: { background: '#ffffff', opacity: 0.92 },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 4,
      style: {
        ...(e.style ?? {}),
        stroke: color,
        strokeWidth: selected ? 2.5 : 1.5,
        ...(isDefault ? { strokeDasharray: '6 4' } : {}),
      },
    };
  });

  return (
    <div className="flow-canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes.map((node) => ({ ...node, selected: node.id === selectedNodeId }))}
        edges={renderedEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={(_, n) => {
          onSelectNode(n.id);
          onSelectEdge(null);
        }}
        onEdgeClick={(_, e) => {
          onSelectEdge(e.id);
          onSelectNode(null);
        }}
        onPaneClick={() => {
          onSelectNode(null);
          onSelectEdge(null);
        }}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} />
        <Controls />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={2}
          maskColor="rgba(240, 242, 245, 0.65)"
          nodeColor={(n) =>
            NODE_TYPE_META[(n.data as FlowCanvasNodeData).nodeType]?.color ?? '#d9d9d9'
          }
        />
        <Panel position="top-right">
          <button className="canvas-action" onClick={handleAutoLayout}>
            自动排版
          </button>
        </Panel>
      </ReactFlow>
      {selectedNodeId == null && selectedEdgeId == null && (
        <div className="canvas-tip">点击节点配置审批/会签/驳回；点击连线配置分支条件</div>
      )}
    </div>
  );
}

export { defaultNodes, defaultEdges };
