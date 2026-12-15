import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  COUNTERSIGN_MODE_META,
  NODE_TYPE_META,
  REJECT_TARGET_META,
  type FlowCanvasNode,
} from '../dsl';
import { describeAssignee } from '../data/orgMock';

/**
 * 自定义节点：左侧色条 + 名称；开始节点无入口，结束节点无出口
 * 审批节点展示审批人，会签节点展示人数与模式，普通审批节点展示驳回目标
 */
function DesignerNode({ data, selected }: NodeProps<FlowCanvasNode>) {
  const meta = NODE_TYPE_META[data.nodeType];
  const isApproval = data.nodeType === 'userTask' || data.nodeType === 'countersign';
  const isCountersign = data.nodeType === 'countersign';
  const readonlyCount = data.fieldPermissions?.filter((p) => p.readonly).length ?? 0;
  const assigneeCount = data.countersign?.assignees.length ?? 0;
  const ccTo = data.ccTo ?? [];
  const modeLabel = COUNTERSIGN_MODE_META[data.countersign?.policy.mode ?? 'all'].label;
  const progress = data.progress;

  return (
    <div
      className={`designer-node${progress ? ` progress-${progress.status}` : ''}`}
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

      {progress && (
        <span className={`node-progress ${progress.status}`}>
          {progress.status === 'done' && '✓ 已完成'}
          {progress.status === 'current' && '● 进行中'}
          {progress.status === 'pending' && '○ 待审批'}
          {progress.status === 'rejected' && '✗ 已驳回'}
          {isCountersign && progress.total != null && progress.total > 0
            ? ` · ${progress.approved ?? 0}/${progress.total}`
            : ''}
        </span>
      )}

      {isApproval && (
        <span
          className="designer-node-assignee"
          style={{
            color: isCountersign
              ? assigneeCount > 0
                ? meta.color
                : '#cf1322'
              : data.assignee
                ? meta.color
                : '#cf1322',
          }}
        >
          {isCountersign
            ? assigneeCount > 0
              ? `会签 · ${assigneeCount} 个审批来源 · ${modeLabel}`
              : '会签 · 未配置会签人'
            : data.assignee
              ? `👤 ${describeAssignee(data.assignee)}`
              : '👤 未配置审批人'}
        </span>
      )}

      {isApproval && readonlyCount > 0 && (
        <span className="designer-node-assignee" style={{ color: meta.color }}>
          {readonlyCount} 个字段只读
        </span>
      )}

      {data.nodeType === 'cc' && (
        <span
          className="designer-node-assignee"
          style={{ color: ccTo.length > 0 ? meta.color : '#cf1322' }}
        >
          {ccTo.length > 0
            ? `抄送 · ${ccTo.map((a) => describeAssignee(a)).join('、')}`
            : '抄送 · 未配置抄送人'}
        </span>
      )}

      {data.nodeType === 'userTask' && data.reject?.enabled && (
        <span className="designer-node-assignee designer-node-reject">
          ↩ 可驳回：{REJECT_TARGET_META[data.reject.target].label}
        </span>
      )}

      {data.nodeType !== 'start' && <Handle type="target" position={Position.Left} />}
      {data.nodeType !== 'end' && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export default memo(DesignerNode);
