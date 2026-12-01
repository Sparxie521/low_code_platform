import { useCallback, useRef } from 'react';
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
const defaultNodes: FlowCanvasNode[] = [
  {
    id: 'start',
    type: 'designer',
    position: { x: 40, y: 220 },
    data: { nodeType: 'start', label: '开始' },
  },
  {
    id: 't1',
    type: 'designer',
    position: { x: 250, y: 220 },
    data: {
      nodeType: 'userTask',
      label: '导师审批',
      assignee: { source: 'user', value: 'u-3002' },
      fieldPermissions: [{ field: 'deviceName', readonly: true }],
      reject: { enabled: true, target: 'initiator' },
    },
  },
  {
    id: 'gwValue',
    type: 'designer',
    position: { x: 470, y: 220 },
    data: { nodeType: 'exclusiveGateway', label: '价值分支' },
  },
  {
    id: 't2',
    type: 'designer',
    position: { x: 690, y: 100 },
    data: {
      nodeType: 'userTask',
      label: '院系领导审批',
      assignee: { source: 'user', value: 'u-3001' },
      fieldPermissions: [{ field: 'value', readonly: true }],
      reject: { enabled: true, target: 'previous' },
    },
  },
  {
    id: 'gwDays',
    type: 'designer',
    position: { x: 920, y: 220 },
    data: { nodeType: 'exclusiveGateway', label: '天数分支' },
  },
  {
    id: 'cc',
    type: 'designer',
    position: { x: 1140, y: 60 },
    data: {
      nodeType: 'cc',
      label: '抄送实验中心主任',
      ccTo: [{ source: 'user', value: 'u-1002' }],
    },
  },
  {
    id: 'cs',
    type: 'designer',
    position: { x: 1370, y: 220 },
    data: {
      nodeType: 'countersign',
      label: '管理员与设备负责人会签',
      countersign: {
        assignees: [
          { source: 'user', value: 'u-2001' },
          { source: 'user', value: 'u-2002' },
        ],
        policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
      },
    },
  },
  {
    id: 'end',
    type: 'designer',
    position: { x: 1610, y: 220 },
    data: { nodeType: 'end', label: '结束' },
  },
];

const defaultEdges: FlowCanvasEdge[] = [
  { id: 'e-start-t1', source: 'start', target: 't1' },
  { id: 'e-t1-gwValue', source: 't1', target: 'gwValue' },
  {
    id: 'e-gwValue-t2',
    source: 'gwValue',
    target: 't2',
    data: {
      mode: 'rule',
      condition: 'value > 50000',
      rule: { field: 'value', operator: '>', value: '50000' },
    },
  },
  {
    id: 'e-gwValue-gwDays',
    source: 'gwValue',
    target: 'gwDays',
    data: { mode: 'expression', isDefault: true },
  },
  { id: 'e-t2-gwDays', source: 't2', target: 'gwDays' },
  {
    id: 'e-gwDays-cc',
    source: 'gwDays',
    target: 'cc',
    data: {
      mode: 'rule',
      condition: 'days > 7',
      rule: { field: 'days', operator: '>', value: '7' },
    },
  },
  {
    id: 'e-gwDays-cs',
    source: 'gwDays',
    target: 'cs',
    data: { mode: 'expression', isDefault: true },
  },
  { id: 'e-cc-cs', source: 'cc', target: 'cs' },
  { id: 'e-cs-end', source: 'cs', target: 'end' },
];

interface Props {
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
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
  onSelectNode,
  onSelectEdge,
  setNodes,
  setEdges,
}: Props) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const idRef = useRef(2);

  /** 一键自动排版：按层级从左到右重排，并回到合适视野 */
  const handleAutoLayout = useCallback(() => {
    setNodes((ns) => autoLayout(ns, edges));
    window.setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 60);
  }, [edges, setNodes, fitView]);

  const onNodesChange = useCallback(
    (changes: NodeChange<FlowCanvasNode>[]) =>
      setNodes((ns) => applyNodeChanges(changes, ns)),
    [setNodes],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<FlowCanvasEdge>[]) =>
      setEdges((es) => applyEdgeChanges(changes, es)),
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

    return {
      ...e,
      label,
      labelStyle: { fontSize: 11, color, fontWeight: 600 },
      labelBgStyle: { background: '#ffffff', opacity: 0.92 },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 4,
      style: {
        ...(e.style ?? {}),
        stroke: color,
        strokeWidth: e.selected ? 2.5 : 1.5,
        ...(isDefault ? { strokeDasharray: '6 4' } : {}),
      },
    };
  });

  return (
    <div className="flow-canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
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
