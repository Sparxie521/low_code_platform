import { useEffect, useState } from 'react';
import {
  APPROVAL_NODE_TYPES,
  ASSIGNEE_SOURCE_META,
  COUNTERSIGN_MODE_META,
  NODE_TYPE_META,
  REJECT_TARGET_META,
  getAncestorIds,
  type AssigneeConfig,
  type AssigneeSource,
  type CountersignConfig,
  type CountersignMode,
  type FlowCanvasEdge,
  type FlowCanvasNode,
  type FlowCanvasNodeData,
  type RejectConfig,
  type RejectTargetType,
} from '../dsl';
import { DEPARTMENTS, ROLES, USERS, describeAssignee } from '../data/orgMock';
import { getApiBase, getFormFields } from '../config';
import { requestJSON } from '../api/errors';

interface Props {
  node: FlowCanvasNode;
  nodes: FlowCanvasNode[];
  edges: FlowCanvasEdge[];
  onChange: (id: string, patch: Partial<FlowCanvasNodeData>) => void;
  onClose: () => void;
}

const ASSIGNEE_SOURCES = Object.entries(ASSIGNEE_SOURCE_META) as [
  AssigneeSource,
  { label: string; hint: string },
][];
const STATIC_SOURCES = ASSIGNEE_SOURCES.filter(
  ([source]) => source !== 'department' && source !== 'catalog',
);

const DEFAULT_COUNTERSIGN: CountersignConfig = {
  assignees: [],
  policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
};

const DEFAULT_REJECT: RejectConfig = { enabled: false, target: 'initiator' };

/** 表单字段类型的中文短标签，用于字段权限行展示 */
const FIELD_TYPE_LABEL: Record<string, string> = {
  text: '文本',
  textarea: '多行文本',
  number: '数字',
  date: '日期',
  daterange: '日期区间',
  select: '下拉',
  radio: '单选',
  checkbox: '多选',
  switch: '开关',
  upload: '附件',
};

/**
 * 节点配置面板：
 * - 审批节点：审批人四种来源 + 字段权限 + 驳回目标
 * - 会签节点：会签模式 + 多个会签来源 + 字段权限
 * - 排他网关：展示出线与默认分支状态，分支条件在连线上配置
 */
export default function NodeConfigPanel({ node, nodes, edges, onChange, onClose }: Props) {
  const { nodeType, label, assignee, fieldPermissions = [] } = node.data;
  const meta = NODE_TYPE_META[nodeType];
  const isUserTask = nodeType === 'userTask';
  const isCountersign = nodeType === 'countersign';
  const isApproval = APPROVAL_NODE_TYPES.includes(nodeType);
  const isGateway = nodeType === 'exclusiveGateway';
  const isCc = nodeType === 'cc';

  const [csSource, setCsSource] = useState<AssigneeSource>('user');
  const [csValue, setCsValue] = useState('');
  const [ccSource, setCcSource] = useState<AssigneeSource>('user');
  const [ccValue, setCcValue] = useState('');
  const [catalog, setCatalog] = useState<{
    roles: { value: string; label: string }[];
    departments: { code: string | null; name: string }[];
    sources: { code: string; name: string }[];
    users: { username: string; realName?: string; status: string }[];
  }>();

  useEffect(() => {
    if (!isUserTask) return;
    const api = getApiBase();
    const controller = new AbortController();
    const get = <T,>(route: string) =>
      requestJSON<T>(`${api}/api/${route}`, { signal: controller.signal });
    void Promise.all([
      get<{ value: string; label: string }[]>('roles'),
      get<{ code: string | null; name: string }[]>('departments'),
      get<{ code: string; name: string }[]>('assignee-sources'),
      get<{ username: string; realName?: string; status: string }[]>('users'),
    ])
      .then(([roles, departments, sources, users]) => {
        if (!controller.signal.aborted) setCatalog({ roles, departments, sources, users });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [isUserTask]);

  const sourceChoices =
    assignee?.source === 'department'
      ? catalog?.departments
      : assignee?.source === 'catalog'
        ? catalog?.sources
        : undefined;

  const readonlyFields = new Map(fieldPermissions.map((p) => [p.field, p.readonly]));

  const setAssigneeSource = (source: AssigneeSource) => {
    onChange(node.id, { assignee: { source, value: '' } });
  };

  const setAssigneeValue = (value: string) => {
    onChange(node.id, { assignee: { source: assignee?.source ?? 'user', value } });
  };

  const toggleField = (field: string, readonly: boolean) => {
    const next = new Map(readonlyFields);
    if (readonly) next.set(field, true);
    else next.delete(field);
    onChange(node.id, {
      fieldPermissions: [...next.entries()].map(([f, ro]) => ({ field: f, readonly: ro })),
    });
  };

  const setAllFields = (readonly: boolean) => {
    onChange(node.id, {
      fieldPermissions: getFormFields().map((f) => ({ field: f.name, readonly })),
    });
  };

  // ---------- 会签 ----------
  const countersign = node.data.countersign ?? DEFAULT_COUNTERSIGN;
  const updateCountersign = (patch: Partial<CountersignConfig>) => {
    onChange(node.id, { countersign: { ...countersign, ...patch } });
  };

  const addCountersignAssignee = () => {
    const value = csValue.trim();
    if (csSource !== 'deptLeader' && !value) return;
    const next: AssigneeConfig =
      csSource === 'deptLeader' ? { source: csSource } : { source: csSource, value };
    if (
      countersign.assignees.some(
        (a) => a.source === next.source && (a.value ?? '') === (next.value ?? ''),
      )
    ) {
      return;
    }
    updateCountersign({ assignees: [...countersign.assignees, next] });
    setCsValue('');
  };

  const removeCountersignAssignee = (index: number) => {
    updateCountersign({
      assignees: countersign.assignees.filter((_, i) => i !== index),
    });
  };

  // ---------- 抄送 ----------
  const ccTo = node.data.ccTo ?? [];
  const updateCcTo = (next: AssigneeConfig[]) => {
    onChange(node.id, { ccTo: next });
  };

  const addCcAssignee = () => {
    const value = ccValue.trim();
    if (ccSource !== 'deptLeader' && !value) return;
    const next: AssigneeConfig =
      ccSource === 'deptLeader' ? { source: ccSource } : { source: ccSource, value };
    if (ccTo.some((a) => a.source === next.source && (a.value ?? '') === (next.value ?? ''))) {
      return;
    }
    updateCcTo([...ccTo, next]);
    setCcValue('');
  };

  const removeCcAssignee = (index: number) => {
    updateCcTo(ccTo.filter((_, i) => i !== index));
  };

  // ---------- 驳回 ----------
  const reject = node.data.reject ?? DEFAULT_REJECT;
  const updateReject = (patch: Partial<RejectConfig>) => {
    onChange(node.id, { reject: { ...reject, ...patch } });
  };

  const ancestorIds = getAncestorIds(node.id, edges);
  const upstreamNodes = nodes.filter(
    (n) => ancestorIds.has(n.id) && n.data.nodeType !== 'start' && n.data.nodeType !== 'end',
  );
  const hasPrevious = edges.some((e) => e.target === node.id);

  // ---------- 网关 ----------
  const gatewayOuts = edges.filter((e) => e.source === node.id);
  const gatewayDefaults = gatewayOuts.filter((e) => e.data?.isDefault);

  return (
    <aside className="config-panel">
      <div className="config-panel-header">
        <span className="config-panel-tag" style={{ color: meta.color, background: meta.bg }}>
          {meta.label}
        </span>
        <button className="config-close" onClick={onClose}>
          ✕
        </button>
      </div>

      <label className="config-field">
        <span className="config-label">节点名称</span>
        <input value={label} onChange={(e) => onChange(node.id, { label: e.target.value })} />
      </label>

      {isApproval ? (
        <>
          {isCountersign ? (
            <>
              <div className="config-section-title">会签规则</div>
              <div className="assignee-source-list">
                {(Object.keys(COUNTERSIGN_MODE_META) as CountersignMode[]).map((mode) => {
                  const modeMeta = COUNTERSIGN_MODE_META[mode];
                  return (
                    <label key={mode} className="assignee-source">
                      <input
                        type="radio"
                        name={`countersign-mode-${node.id}`}
                        checked={countersign.policy.mode === mode}
                        onChange={() =>
                          updateCountersign({
                            policy: { ...countersign.policy, mode },
                          })
                        }
                      />
                      <span className="assignee-source-label">{modeMeta.label}</span>
                      <span className="assignee-source-hint">{modeMeta.hint}</span>
                    </label>
                  );
                })}
              </div>

              {countersign.policy.mode === 'percentage' && (
                <label className="config-field">
                  <span className="config-label">通过阈值（%）</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={0.01}
                    value={countersign.policy.threshold ?? 66.67}
                    onChange={(e) =>
                      updateCountersign({
                        policy: {
                          ...countersign.policy,
                          threshold: Number(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="assignee-source-hint">
                    按精确比值判定：3 人 2 票 = 66.666…%，阈值 66.66 通过、66.67 不通过
                  </span>
                </label>
              )}

              <div className="config-section-title">
                会签人
                <span className="config-section-actions">
                  <span className="count-badge">{countersign.assignees.length} 个来源</span>
                </span>
              </div>

              {countersign.assignees.length === 0 ? (
                <div className="assignee-resolved warning">
                  尚未配置会签人。n = 0 会导致导出校验失败。
                </div>
              ) : (
                <div className="cs-assignee-list">
                  {countersign.assignees.map((a, index) => (
                    <div key={`${a.source}-${a.value ?? ''}-${index}`} className="cs-assignee-row">
                      <span>
                        {index + 1}. {describeAssignee(a)}
                        <span className="cs-source-tag">
                          {ASSIGNEE_SOURCE_META[a.source].label}
                        </span>
                      </span>
                      <button
                        className="link danger"
                        onClick={() => removeCountersignAssignee(index)}
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="assignee-add">
                <select
                  value={csSource}
                  onChange={(e) => {
                    setCsSource(e.target.value as AssigneeSource);
                    setCsValue('');
                  }}
                >
                  {STATIC_SOURCES.map(([source, m]) => (
                    <option key={source} value={source}>
                      {m.label}
                    </option>
                  ))}
                </select>

                {csSource === 'user' && (
                  <select value={csValue} onChange={(e) => setCsValue(e.target.value)}>
                    <option value="">选择用户</option>
                    {DEPARTMENTS.map((d) => (
                      <optgroup key={d.id} label={d.name}>
                        {USERS.filter((u) => u.deptId === d.id).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}

                {csSource === 'role' && (
                  <select value={csValue} onChange={(e) => setCsValue(e.target.value)}>
                    <option value="">选择角色</option>
                    {ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}（{r.id}）
                      </option>
                    ))}
                  </select>
                )}

                {csSource === 'deptLeader' && (
                  <span className="assignee-resolved-inline">按发起人部门自动解析</span>
                )}

                {csSource === 'formField' && (
                  <input
                    value={csValue}
                    placeholder="如 applicant.tutor"
                    onChange={(e) => setCsValue(e.target.value)}
                  />
                )}

                <button
                  className="primary"
                  disabled={csSource !== 'deptLeader' && !csValue.trim()}
                  onClick={addCountersignAssignee}
                >
                  添加会签人
                </button>
              </div>

              <div className="assignee-resolved">
                会签规则：一票否决（任一人驳回直接终止）+ 全员同意自动流转（与后端会签实现一致）。
                角色 / 部门负责人 / 表单字段在运行时可能解析为多人，待办数 N 以实际人数为准。
                会签节点不支持自定义驳回目标。
              </div>
            </>
          ) : (
            <>
              <div className="config-section-title">审批人</div>
              <div className="assignee-source-list">
                {(catalog ? ASSIGNEE_SOURCES : STATIC_SOURCES).map(([source, m]) => (
                  <label key={source} className="assignee-source">
                    <input
                      type="radio"
                      name={`assignee-${node.id}`}
                      checked={assignee?.source === source}
                      onChange={() => setAssigneeSource(source)}
                    />
                    <span className="assignee-source-label">{m.label}</span>
                    <span className="assignee-source-hint">{m.hint}</span>
                  </label>
                ))}
              </div>

              {assignee?.source === 'user' && (
                <label className="config-field">
                  <span className="config-label">选择用户</span>
                  <select
                    value={assignee.value ?? ''}
                    onChange={(e) => setAssigneeValue(e.target.value)}
                  >
                    <option value="">-- 请选择 --</option>
                    {catalog
                      ? catalog.users
                          .filter((user) => user.status === 'ACTIVE')
                          .map((user) => (
                            <option key={user.username} value={user.username}>
                              {user.realName ?? user.username}
                            </option>
                          ))
                      : DEPARTMENTS.map((d) => (
                          <optgroup key={d.id} label={d.name}>
                            {USERS.filter((u) => u.deptId === d.id).map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                  </select>
                </label>
              )}

              {assignee?.source === 'role' && (
                <label className="config-field">
                  <span className="config-label">选择角色</span>
                  <select
                    value={assignee.value ?? ''}
                    onChange={(e) => setAssigneeValue(e.target.value)}
                  >
                    <option value="">-- 请选择 --</option>
                    {catalog
                      ? catalog.roles.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}（{r.value}）
                          </option>
                        ))
                      : ROLES.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}（{r.id}）
                          </option>
                        ))}
                  </select>
                </label>
              )}

              {sourceChoices && (
                <label className="config-field">
                  <span className="config-label">
                    {assignee?.source === 'department' ? '选择部门' : '选择审批人来源'}
                  </span>
                  <select
                    value={assignee?.value ?? ''}
                    onChange={(event) => setAssigneeValue(event.target.value)}
                  >
                    <option value="">-- 请选择 --</option>
                    {sourceChoices.map(
                      (option) =>
                        option.code && (
                          <option key={option.code} value={option.code}>
                            {option.name}（{option.code}）
                          </option>
                        ),
                    )}
                  </select>
                </label>
              )}

              {assignee?.source === 'deptLeader' && (
                <div className="assignee-resolved">
                  审批人 = 申请人所在部门的负责人，运行时自动解析，无需选择
                </div>
              )}

              {assignee?.source === 'formField' && (
                <label className="config-field">
                  <span className="config-label">表单人员字段</span>
                  <input
                    placeholder="如 applicant.tutor"
                    value={assignee.value ?? ''}
                    onChange={(e) => setAssigneeValue(e.target.value)}
                  />
                </label>
              )}

              {assignee && (
                <div className="assignee-summary">
                  当前审批人：<strong>{describeAssignee(assignee)}</strong>
                </div>
              )}
            </>
          )}

          <div className="config-section-title">
            字段权限
            <span className="config-section-actions">
              <button className="link" onClick={() => setAllFields(true)}>
                全部只读
              </button>
              <button className="link" onClick={() => setAllFields(false)}>
                全部可编辑
              </button>
            </span>
          </div>
          <div className="field-perm-list">
            {getFormFields().map((f) => {
              const readonly = readonlyFields.get(f.name) ?? false;
              return (
                <div key={f.name} className="field-perm-row">
                  <span>
                    {f.label}
                    {f.required && (
                      <em className="field-required" title="必填">
                        *
                      </em>
                    )}
                    <code>{f.name}</code>
                    {f.type && (
                      <span className="field-type">{FIELD_TYPE_LABEL[f.type] ?? f.type}</span>
                    )}
                  </span>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={readonly}
                      onChange={(e) => toggleField(f.name, e.target.checked)}
                    />
                    <span className={readonly ? 'ro' : 'rw'}>{readonly ? '只读' : '可编辑'}</span>
                  </label>
                </div>
              );
            })}
          </div>

          {isUserTask && (
            <>
              <div className="config-section-title">驳回设置</div>
              <label className="reject-toggle">
                <input
                  type="checkbox"
                  checked={reject.enabled}
                  onChange={(e) => updateReject({ enabled: e.target.checked })}
                />
                <span>允许驳回</span>
              </label>

              {reject.enabled && (
                <>
                  <div className="assignee-source-list">
                    {(Object.keys(REJECT_TARGET_META) as RejectTargetType[]).map((target) => {
                      const targetMeta = REJECT_TARGET_META[target];
                      const disabled =
                        (target === 'previous' && !hasPrevious) ||
                        (target === 'node' && upstreamNodes.length === 0);
                      return (
                        <label
                          key={target}
                          className={disabled ? 'assignee-source disabled' : 'assignee-source'}
                        >
                          <input
                            type="radio"
                            name={`reject-target-${node.id}`}
                            checked={reject.target === target}
                            disabled={disabled}
                            onChange={() =>
                              updateReject({
                                target,
                                nodeId:
                                  target === 'node'
                                    ? (reject.nodeId ?? upstreamNodes[0]?.id)
                                    : undefined,
                              })
                            }
                          />
                          <span className="assignee-source-label">{targetMeta.label}</span>
                          <span className="assignee-source-hint">{targetMeta.hint}</span>
                        </label>
                      );
                    })}
                  </div>

                  {reject.target === 'node' && (
                    <label className="config-field">
                      <span className="config-label">驳回目标节点</span>
                      <select
                        value={reject.nodeId ?? ''}
                        onChange={(e) => updateReject({ nodeId: e.target.value })}
                      >
                        <option value="">-- 选择上游节点 --</option>
                        {upstreamNodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.data.label}（{n.id}）
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="assignee-resolved">
                    驳回后实例回到
                    RUNNING，发起人可修改后重新提交。驳回目标只能选当前节点上游路径上的节点。
                  </div>
                </>
              )}
            </>
          )}
        </>
      ) : isCc ? (
        <>
          <div className="config-section-title">
            抄送对象
            <span className="config-section-actions">
              <span className="count-badge">{ccTo.length} 个来源</span>
            </span>
          </div>

          {ccTo.length === 0 ? (
            <div className="assignee-resolved warning">尚未配置抄送人，导出校验会失败。</div>
          ) : (
            <div className="cs-assignee-list">
              {ccTo.map((a, index) => (
                <div key={`${a.source}-${a.value ?? ''}-${index}`} className="cs-assignee-row">
                  <span>
                    {index + 1}. {describeAssignee(a)}
                    <span className="cs-source-tag">{ASSIGNEE_SOURCE_META[a.source].label}</span>
                  </span>
                  <button className="link danger" onClick={() => removeCcAssignee(index)}>
                    移除
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="assignee-add">
            <select
              value={ccSource}
              onChange={(e) => {
                setCcSource(e.target.value as AssigneeSource);
                setCcValue('');
              }}
            >
              {STATIC_SOURCES.map(([source, m]) => (
                <option key={source} value={source}>
                  {m.label}
                </option>
              ))}
            </select>

            {ccSource === 'user' && (
              <select value={ccValue} onChange={(e) => setCcValue(e.target.value)}>
                <option value="">选择用户</option>
                {DEPARTMENTS.map((d) => (
                  <optgroup key={d.id} label={d.name}>
                    {USERS.filter((u) => u.deptId === d.id).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}

            {ccSource === 'role' && (
              <select value={ccValue} onChange={(e) => setCcValue(e.target.value)}>
                <option value="">选择角色</option>
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}（{r.id}）
                  </option>
                ))}
              </select>
            )}

            {ccSource === 'deptLeader' && (
              <span className="assignee-resolved-inline">按发起人部门自动解析</span>
            )}

            {ccSource === 'formField' && (
              <input
                value={ccValue}
                placeholder="如 applicant.tutor"
                onChange={(e) => setCcValue(e.target.value)}
              />
            )}

            <button
              className="primary"
              disabled={ccSource !== 'deptLeader' && !ccValue.trim()}
              onClick={addCcAssignee}
            >
              添加抄送人
            </button>
          </div>

          <div className="assignee-resolved">
            抄送不阻塞流程且无需确认，仅生成知会记录，到达本节点后流程自动继续。
          </div>
        </>
      ) : isGateway ? (
        <>
          <div className="config-section-title">分支配置</div>
          <div className="assignee-resolved">
            当前出线 {gatewayOuts.length} 条，默认分支 {gatewayDefaults.length} 条。
            点击画布上的连线配置条件表达式或设为默认分支；排他网关按出线顺序匹配，必须且只能有 1
            条默认分支。
          </div>
        </>
      ) : (
        <div className="assignee-resolved">
          {nodeType === 'start' || nodeType === 'end'
            ? '开始 / 结束节点无需额外配置'
            : '该节点类型暂不需要审批人配置'}
        </div>
      )}
    </aside>
  );
}
