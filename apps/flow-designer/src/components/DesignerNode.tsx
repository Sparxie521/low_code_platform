import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_TYPE_META, type FlowCanvasNode } from '../dsl';

/** 自定义节点：左侧色条 + 名称；开始节点无入口，结束节点无出口 */
function DesignerNode({ data, selected }: NodeProps<FlowCanvasNode>) {
  const meta = NODE_TYPE_META[data.nodeType];
  return (
    <div
      className="designer-node"
      style={{
        borderColor: selected ? meta.color : '#d9d9d9',
        background: meta.bg,
        boxShadow: selected ? `0 0 0 2px ${meta.color}33` : 'none',
      }}
    >
      <span className="designer-node-bar" style={{ background: meta.color }} />
      <span className="designer-node-label" style={{ color: meta.color }}>
        {data.label}
      </span>
      {data.nodeType !== 'start' && <Handle type="target" position={Position.Left} />}
      {data.nodeType !== 'end' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export default memo(DesignerNode);
