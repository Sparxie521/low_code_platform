import {
  CONDITION_OPERATORS,
  NODE_TYPE_META,
  composeCondition,
  type ConditionMode,
  type ConditionRule,
  type FlowCanvasEdge,
  type FlowCanvasEdgeData,
  type FlowCanvasNode,
} from '../dsl';
import { getFormFields } from '../config';

interface Props {
  edge: FlowCanvasEdge;
  sourceNode: FlowCanvasNode;
  targetNode: FlowCanvasNode;
  /** 该出线在源节点所有出线中的顺序（1 起） */
  priority: number;
  total: number;
  onChange: (id: string, patch: Partial<FlowCanvasEdgeData>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/** 顶层常量：默认条件规则，字段从运行时配置动态读取 */
function makeDefaultRule(): ConditionRule {
  const fields = getFormFields();
  return {
    field: fields.find((f) => f.name === 'days')?.name ?? fields[0]?.name ?? '',
    operator: '>',
    value: '',
  };
}

/**
 * 连线配置面板：点画布上的连线弹出
 * - 排他网关出线：规则模式（字段+运算符+值）/ 表达式模式，或设为默认分支
 * - 其他连线：只展示说明，条件分支统一收口到显式网关
 */
export default function EdgeConfigPanel({
  edge,
  sourceNode,
  targetNode,
  priority,
  total,
  onChange,
  onDelete,
  onClose,
}: Props) {
  const isGateway = sourceNode.data.nodeType === 'exclusiveGateway';
  const meta = NODE_TYPE_META[sourceNode.data.nodeType];
  const data = edge.data ?? {};
  const isDefault = Boolean(data.isDefault);
  const mode: ConditionMode = data.mode ?? (data.condition ? 'expression' : 'rule');
  const rule = data.rule ?? makeDefaultRule();
  const condition = data.condition ?? '';

  const update = (patch: Partial<FlowCanvasEdgeData>) => onChange(edge.id, patch);

  const updateRule = (patch: Partial<ConditionRule>) => {
    const nextRule = { ...rule, ...patch };
    const nextCondition = composeCondition(nextRule);
    update({
      mode: 'rule',
      rule: nextRule,
      condition: nextCondition || undefined,
      isDefault: false,
    });
  };

  return (
    <aside className="config-panel">
      <div className="config-panel-header">
        <span className="config-panel-tag" style={{ color: meta.color, background: meta.bg }}>
          连线配置
        </span>
        <button className="config-close" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="edge-summary">
        <strong>{sourceNode.data.label}</strong>
        <span className="edge-arrow">→</span>
        <strong>{targetNode.data.label}</strong>
      </div>

      {isGateway ? (
        <>
          {total > 1 && (
            <div className="edge-priority">
              出线优先级：第 {priority} 条 / 共 {total} 条（从上到下匹配）
            </div>
          )}

          <label className="reject-toggle">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) =>
                update({
                  isDefault: e.target.checked,
                  condition: e.target.checked ? undefined : data.condition,
                })
              }
            />
            <span>设为默认分支（兜底）</span>
          </label>

          {isDefault ? (
            <div className="assignee-resolved">
              默认分支：其他条件分支都不成立时走这条。默认分支不能再配置条件。
            </div>
          ) : (
            <>
              <div className="condition-tabs">
                <button
                  className={mode === 'rule' ? 'condition-tab active' : 'condition-tab'}
                  onClick={() => update({ mode: 'rule', isDefault: false })}
                >
                  规则配置
                </button>
                <button
                  className={mode === 'expression' ? 'condition-tab active' : 'condition-tab'}
                  onClick={() => update({ mode: 'expression', isDefault: false })}
                >
                  表达式
                </button>
              </div>

              {mode === 'rule' ? (
                <>
                  <div className="condition-rule-row">
                    <select
                      value={rule.field}
                      onChange={(e) => updateRule({ field: e.target.value })}
                    >
                      {getFormFields().map((f) => (
                        <option key={f.name} value={f.name}>
                          {f.label}（{f.name}）
                        </option>
                      ))}
                    </select>
                    <select
                      value={rule.operator}
                      onChange={(e) =>
                        updateRule({ operator: e.target.value as ConditionRule['operator'] })
                      }
                    >
                      {CONDITION_OPERATORS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                    <input
                      value={rule.value}
                      placeholder="值，如 7"
                      onChange={(e) => updateRule({ value: e.target.value })}
                    />
                  </div>
                  <div className="condition-preview">
                    <span>生成表达式</span>
                    <code>{condition || '（填写完整后生成）'}</code>
                  </div>
                </>
              ) : (
                <label className="config-field">
                  <span className="config-label">条件表达式</span>
                  <textarea
                    rows={3}
                    value={condition}
                    placeholder="例如 days > 7，字符串用单引号：status === 'urgent'"
                    onChange={(e) =>
                      update({
                        mode: 'expression',
                        condition: e.target.value,
                        isDefault: false,
                      })
                    }
                  />
                </label>
              )}
            </>
          )}

          <div className="assignee-resolved">
            排他网关按出线顺序求值：第一条成立的分支执行，全部不成立时走默认分支。请至少配置 2
            条出线。
          </div>
        </>
      ) : (
        <div className="assignee-resolved">
          只有「排他网关」的出线可以配置条件与默认分支。当前连线按顺序直接执行。
        </div>
      )}

      <button className="danger" onClick={() => onDelete(edge.id)}>
        删除该连线
      </button>
    </aside>
  );
}
