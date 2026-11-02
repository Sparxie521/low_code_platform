import { NODE_TYPE_META, type FlowNodeType } from '../dsl';

export const DND_MIME = 'application/x-flow-node-type';

const entries = Object.entries(NODE_TYPE_META) as [
  FlowNodeType,
  (typeof NODE_TYPE_META)[FlowNodeType],
][];

/** 左侧节点面板：把节点类型拖进画布 */
export default function NodePanel() {
  return (
    <aside className="node-panel">
      <div className="node-panel-title">节点面板</div>
      {entries.map(([type, meta]) => (
        <div
          key={type}
          className="node-panel-item"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DND_MIME, type);
            e.dataTransfer.effectAllowed = 'move';
          }}
          style={{ borderLeftColor: meta.color, background: meta.bg }}
        >
          <span style={{ color: meta.color }}>{meta.label}</span>
        </div>
      ))}
      <div className="node-panel-tip">拖到右侧画布；连线后按 Delete 删除</div>
    </aside>
  );
}
