import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  List,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';
import type { FormSchema } from '@lowcode/dsl-schema';

import { ApiClientError } from '../api/errors';
import { useSessionUsername } from '../auth/PasswordSession';
import {
  actPlatformTask,
  getPlatformDetail,
  getPlatformForm,
  getPlatformTodo,
  listPlatformFlows,
  listPlatformUsers,
  type PlatformAction,
  type PlatformDetail,
  type PlatformFlow,
  type PlatformForm,
  type PlatformTodoTask,
  type PlatformUser,
} from '../api/platform';
import { FormRenderer } from '../renderer/FormRenderer';

const { Text } = Typography;

const DEFAULT_USER = 'u-1001';
/** 与「申请与审批」页签共用当前身份（localStorage），两个页签默认都从 u-1001 开始 */
const STORAGE_USER_KEY = 'workspace_current_user';

const INSTANCE_STATUS: Record<string, { color: string; text: string }> = {
  RUNNING: { color: 'gold', text: '审批中' },
  COMPLETED: { color: 'green', text: '已完成' },
  REJECTED: { color: 'red', text: '已驳回' },
  WITHDRAWN: { color: 'default', text: '已撤销' },
};

const TASK_STATUS: Record<string, { color: string; text: string }> = {
  PENDING: { color: 'gold', text: '待处理' },
  PENDING_TRANSFER: { color: 'purple', text: '转交中' },
  APPROVED: { color: 'green', text: '已同意' },
  REJECTED: { color: 'red', text: '已驳回' },
  ABSTAINED: { color: 'blue', text: '已弃权' },
  CANCELLED: { color: 'default', text: '已取消' },
};

const ACTION_TEXT: Record<PlatformAction, string> = {
  APPROVED: '同意',
  REJECTED: '驳回',
  ABSTAINED: '弃权',
};

function errorText(error: unknown): string {
  return error instanceof ApiClientError ? error.toDisplay() : String(error);
}

function taskKey(task: PlatformTodoTask): string {
  return task.taskId ?? String(task.id);
}

function formatTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', { hour12: false });
}

/** MySQL 返回的表单 DSL 只有 fields / rules，补上 FormRenderer 需要的壳 */
function toFormSchema(form: PlatformForm): FormSchema {
  const dsl = form.dslJson ?? {};
  const schema = {
    schemaVersion: dsl.schemaVersion ?? 'v1-draft',
    id: `platform-form-${form.id}`,
    name: form.name,
    fields: Array.isArray(dsl.fields) ? dsl.fields : [],
    ...(Array.isArray(dsl.rules) && dsl.rules.length ? { rules: dsl.rules } : {}),
  };
  return schema as unknown as FormSchema;
}

/**
 * 待办中心 + 审批详情（真实 MySQL 待办）
 *
 * 数据全部来自 MySQL 后端（经 Web 代理 /platform-api）：
 * - 待办：GET /api/my-todo?assignee=<当前身份>（含有效代理范围内的代理待办 delegated=true）
 * - 详情：GET /api/instances/:id（实例、任务、表单快照、发布版本）
 * - 审批：POST /api/tasks/:id/act（同意 / 驳回 / 弃权 + 审批意见，写入审计）
 */
export function TodoPage() {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const sessionUsername = useSessionUsername();
  const [currentUser, setCurrentUser] = useState<string>(() => {
    if (sessionUsername) return sessionUsername;
    try {
      return localStorage.getItem(STORAGE_USER_KEY) || DEFAULT_USER;
    } catch {
      return DEFAULT_USER;
    }
  });
  const [todos, setTodos] = useState<PlatformTodoTask[]>([]);
  const [flows, setFlows] = useState<PlatformFlow[]>([]);
  const [forms, setForms] = useState<Record<number, PlatformForm>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlatformDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [offline, setOffline] = useState<string | null>(null);

  const seqRef = useRef(0);
  const detailSeqRef = useRef(0);

  const userLabel = useCallback(
    (username?: string | null) => {
      if (!username) return '—';
      const user = users.find((item) => item.username === username);
      return user?.realName ? `${user.realName}（${username}）` : username;
    },
    [users],
  );

  const loadDetail = useCallback(async (instanceId: number) => {
    const seq = detailSeqRef.current + 1;
    detailSeqRef.current = seq;
    setDetailLoading(true);
    try {
      const next = await getPlatformDetail(instanceId);
      if (seq === detailSeqRef.current) setDetail(next);
    } catch (error) {
      if (seq === detailSeqRef.current) {
        message.error(errorText(error));
        setDetail(null);
      }
    } finally {
      if (seq === detailSeqRef.current) setDetailLoading(false);
    }
  }, []);

  const refresh = useCallback(async (user: string) => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    try {
      // 真实 MySQL 待办：taskId / title / nodeName / applicant / formData / delegated
      const rows = await getPlatformTodo(user);
      if (seq !== seqRef.current) return;
      setTodos(
        rows.map((task) => ({
          ...task,
          title: task.title ?? `申请 #${task.instanceId}`,
          nodeName: task.nodeName ?? task.nodeId,
        })),
      );
      setOffline(null);
    } catch (error) {
      if (seq !== seqRef.current) return;
      setTodos([]);
      setSelectedKey(null);
      setDetail(null);
      setOffline(errorText(error));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  // 挂载：加载身份列表 + 流程/表单元数据（用于详情只读回显）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [userList, flowList] = await Promise.all([listPlatformUsers(), listPlatformFlows()]);
        if (cancelled) return;
        setUsers(userList);
        setFlows(flowList);
        setCurrentUser((previous) =>
          userList.length > 0 && !userList.some((user) => user.username === previous)
            ? userList[0]!.username
            : previous,
        );
        const loaded: Record<number, PlatformForm> = {};
        await Promise.all(
          [...new Set(flowList.map((flow) => flow.formRef))].map(async (formRef) => {
            try {
              loaded[formRef] = await getPlatformForm(formRef);
            } catch {
              // 元数据读不到时详情退化为 JSON 展示
            }
          }),
        );
        if (!cancelled) setForms(loaded);
      } catch (error) {
        if (!cancelled) setOffline(errorText(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void refresh(currentUser);
  }, [currentUser, refresh]);

  // 选中的待办被处理后自动选下一条；首次加载自动选第一条
  useEffect(() => {
    if (todos.length === 0) {
      if (selectedKey !== null) {
        setSelectedKey(null);
        setDetail(null);
      }
      return;
    }
    if (selectedKey && todos.some((item) => taskKey(item) === selectedKey)) return;
    if (selectedKey) {
      setSelectedKey(null);
      setDetail(null);
      return;
    }
    const first = todos[0]!;
    setSelectedKey(taskKey(first));
    void loadDetail(first.instanceId);
  }, [todos, selectedKey, loadDetail]);

  const activeTodo = useMemo(
    () => todos.find((item) => taskKey(item) === selectedKey) ?? null,
    [todos, selectedKey],
  );

  const detailSchema = useMemo(() => {
    if (!detail) return undefined;
    const flow = flows.find((item) => item.id === detail.instance.flowDefId);
    const form = flow ? forms[flow.formRef] : undefined;
    return form ? toFormSchema(form) : undefined;
  }, [detail, flows, forms]);

  const nodeNameOf = useCallback(
    (nodeId?: string | null): string => {
      if (!nodeId) return '—';
      const snapshot = detail?.flowSnapshot ?? detail?.instance.flowSnapshot;
      return snapshot?.nodes?.find((node) => node.id === nodeId)?.name ?? nodeId;
    },
    [detail],
  );

  const selectTask = (task: PlatformTodoTask) => {
    setSelectedKey(taskKey(task));
    setComment('');
    void loadDetail(task.instanceId);
  };

  const handleUserChange = (value: string) => {
    try {
      localStorage.setItem(STORAGE_USER_KEY, value);
      window.dispatchEvent(new Event('form-user-changed'));
    } catch {
      // 忽略本地存储失败
    }
    detailSeqRef.current += 1;
    setSelectedKey(null);
    setDetail(null);
    setDetailLoading(false);
    setTodos([]);
    setComment('');
    setCurrentUser(value);
  };

  const handleAct = async (action: PlatformAction) => {
    if (!activeTodo) return;
    setBusy(true);
    try {
      await actPlatformTask({
        taskId: activeTodo.taskId ?? activeTodo.id,
        actor: currentUser,
        action,
        comment: comment.trim() || undefined,
      });
      message.success(`已${ACTION_TEXT[action]}`);
      setComment('');
      // 已处理的待办立即从列表移除，刷新后自动选下一条
      setTodos((previous) => previous.filter((item) => taskKey(item) !== taskKey(activeTodo)));
      setSelectedKey(null);
      setDetail(null);
      await refresh(currentUser);
    } catch (error) {
      message.error(errorText(error));
      // 冲突/越权等错误后以服务端为准重新拉取
      if (!(sessionUsername && error instanceof ApiClientError && error.status === 401)) {
        await refresh(currentUser);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      {offline ? (
        <Alert
          type="warning"
          showIcon
          message="没连上 MySQL 后端（/platform-api）"
          description={`请确认 apps/server（3001）与 MySQL 已启动；待办数据来自真实数据库，不再展示静态演示数据。${offline}`}
        />
      ) : null}

      <Row gutter={16}>
        {/* 左侧：真实 MySQL 待办列表 */}
        <Col xs={24} lg={10}>
          <Card
            size="small"
            title="我的待办"
            extra={
              <Space size={8} wrap>
                {!sessionUsername && (
                  <Select
                    size="small"
                    style={{ width: 190 }}
                    value={currentUser}
                    options={users.map((user) => ({
                      value: user.username,
                      label: user.realName ? `${user.realName}（${user.username}）` : user.username,
                    }))}
                    onChange={handleUserChange}
                    aria-label="当前身份"
                  />
                )}
                <Button
                  size="small"
                  onClick={() => void refresh(currentUser)}
                  loading={loading}
                  title="从 MySQL 重新拉取待办"
                >
                  刷新
                </Button>
              </Space>
            }
          >
            <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
              {userLabel(currentUser)} 的 MySQL 待办（GET /platform-api/api/my-todo）·
              发起申请请到「申请与审批」页签
            </Text>
            {todos.length === 0 ? (
              <Empty
                description={loading ? '正在加载待办…' : '当前身份暂无待办'}
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            ) : (
              <List
                size="small"
                dataSource={todos}
                renderItem={(task) => (
                  <List.Item
                    style={{
                      cursor: 'pointer',
                      background: taskKey(task) === selectedKey ? '#f0f7ff' : undefined,
                    }}
                    onClick={() => selectTask(task)}
                  >
                    <List.Item.Meta
                      title={
                        <Space size={8} wrap>
                          <Text strong>{task.title}</Text>
                          <Tag color="gold">{task.nodeName}</Tag>
                          <Tag>实例 #{task.instanceId}</Tag>
                          {task.delegated ? <Tag color="purple">代理待办</Tag> : null}
                        </Space>
                      }
                      description={`发起人 ${userLabel(task.applicant)} · 提交 ${formatTime(task.createdAt)} · 任务 #${taskKey(task)}${
                        task.batch > 1 ? ` · 第 ${task.batch} 批` : ''
                      }`}
                    />
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>

        {/* 右侧：真实实例详情 + 审批操作 */}
        <Col xs={24} lg={14}>
          {detailLoading && !detail ? (
            <Card size="small">
              <Space>
                <Spin size="small" />
                <Text type="secondary">正在加载详情…</Text>
              </Space>
            </Card>
          ) : null}
          {detail ? (
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Card
                size="small"
                title={`实例 #${detail.instance.id} · ${detail.flowSnapshot?.name ?? '申请详情'}`}
                extra={
                  <Space size={6}>
                    {activeTodo ? <Tag color="gold">待我审批</Tag> : null}
                    <Tag color={INSTANCE_STATUS[detail.instance.status]?.color ?? 'default'}>
                      {INSTANCE_STATUS[detail.instance.status]?.text ?? detail.instance.status}
                    </Tag>
                  </Space>
                }
              >
                <Descriptions
                  size="small"
                  column={2}
                  items={[
                    {
                      key: 'applicant',
                      label: '发起人',
                      children: userLabel(detail.instance.startedBy),
                    },
                    {
                      key: 'node',
                      label: '当前节点',
                      children: nodeNameOf(detail.instance.currentNode),
                    },
                    {
                      key: 'time',
                      label: '提交时间',
                      children: formatTime(detail.instance.createdAt),
                    },
                    {
                      key: 'finishedAt',
                      label: '终结时间',
                      children: formatTime(detail.instance.finishedAt),
                    },
                    {
                      key: 'version',
                      label: '发布版本',
                      children:
                        detail.publishedVersion?.version ?? detail.instance.flowVersion ?? '—',
                    },
                    { key: 'flow', label: '流程', children: `#${detail.instance.flowDefId}` },
                    {
                      key: 'mytask',
                      label: '我的任务',
                      children: activeTodo
                        ? `#${taskKey(activeTodo)} · ${userLabel(activeTodo.assignee)}${
                            activeTodo.delegated
                              ? `（代理，委托人 ${userLabel(activeTodo.assignee)}）`
                              : ''
                          }`
                        : '—',
                    },
                  ]}
                />
              </Card>

              <Card size="small" title="申请内容（只读）">
                {detailSchema ? (
                  <FormRenderer
                    key={detail.instance.id}
                    schema={detailSchema}
                    readOnly
                    hideSubmit
                    initialValues={detail.instance.formSnapshot ?? {}}
                  />
                ) : (
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                    {JSON.stringify(detail.instance.formSnapshot ?? {}, null, 2)}
                  </pre>
                )}
              </Card>

              <Card size="small" title="审批流转">
                <Timeline
                  items={detail.tasks.map((task) => ({
                    key: task.id,
                    color:
                      task.status === 'REJECTED'
                        ? 'red'
                        : task.status === 'APPROVED'
                          ? 'green'
                          : task.status === 'PENDING'
                            ? 'blue'
                            : 'gray',
                    children: `${nodeNameOf(task.nodeId)} · ${userLabel(task.assignee)} · ${
                      TASK_STATUS[task.status]?.text ?? task.status
                    }${task.comment ? ` · 意见：${task.comment}` : ''} · 第 ${task.batch} 批`,
                  }))}
                />
              </Card>

              {activeTodo ? (
                <Card
                  size="small"
                  title={
                    activeTodo.delegated
                      ? `审批操作（代理 ${userLabel(activeTodo.assignee)}）`
                      : '审批操作'
                  }
                >
                  <Input.TextArea
                    rows={3}
                    placeholder="审批意见（可空）"
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                  />
                  <Space style={{ marginTop: 12 }} wrap>
                    <Button
                      type="primary"
                      loading={busy}
                      onClick={() => void handleAct('APPROVED')}
                    >
                      同意
                    </Button>
                    <Button danger loading={busy} onClick={() => void handleAct('REJECTED')}>
                      驳回
                    </Button>
                    <Button loading={busy} onClick={() => void handleAct('ABSTAINED')}>
                      弃权
                    </Button>
                  </Space>
                  <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                    同意 / 驳回 / 弃权会真实调用 MySQL 后端 act 接口（x-user-id: {currentUser}
                    ），成功后自动刷新待办。
                  </Text>
                </Card>
              ) : null}
            </Space>
          ) : !detailLoading ? (
            <Card size="small">
              <Text type="secondary">左边选一条待办看详情</Text>
            </Card>
          ) : null}
        </Col>
      </Row>
    </Space>
  );
}
