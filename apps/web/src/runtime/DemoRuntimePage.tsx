import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Input,
  List,
  Select,
  Space,
  Tabs,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';

import {
  actTask,
  createInstance,
  fetchDone,
  fetchInstance,
  fetchPublishedApps,
  fetchTodo,
  fetchUsers,
  transferTask,
  type DoneItemDto,
  type InstanceDto,
  type PublishedAppDto,
  type TaskAction,
  type TodoItemDto,
  type UserDto,
} from '../api/workflow';
import { ApiClientError } from '../api/errors';
import { DEVICE_BORROW_SCHEMA } from '../model/examples';
import { FormRenderer } from '../renderer/FormRenderer';
import type { ValidationResult } from '../renderer/validate';

const { Text, Title } = Typography;

const STATUS_META = {
  RUNNING: { color: 'gold', text: '审批中' },
  COMPLETED: { color: 'green', text: '已完成' },
  REJECTED: { color: 'red', text: '已驳回' },
} as const;

const TASK_STATUS_META: Record<string, { color: string; text: string }> = {
  PENDING: { color: 'gold', text: '待处理' },
  APPROVED: { color: 'green', text: '已同意' },
  REJECTED: { color: 'red', text: '已驳回' },
  ABSTAINED: { color: 'blue', text: '已弃权' },
  CANCELLED: { color: 'default', text: '已取消' },
};

const LOG_TEXT: Record<string, string> = {
  start: '发起',
  approve: '同意',
  reject: '驳回',
  abstain: '弃权',
  transfer: '转交',
  'countersign-done': '会签完成',
  'countersign-failed': '会签未通过',
  cc: '抄送',
  rewind: '回退',
  'late-vote': '迟到投票',
};

/**
 * 运行页（FT-03）：申请 → 待办 → 已办 → 实例详情。
 * 字段权限来自实例详情，会签节点支持弃权，待办支持转交。
 */
export function DemoRuntimePage() {
  const [users, setUsers] = useState<UserDto[]>([]);
  const [currentUser, setCurrentUser] = useState('zhang');
  const [todos, setTodos] = useState<TodoItemDto[]>([]);
  const [done, setDone] = useState<DoneItemDto[]>([]);
  const [detail, setDetail] = useState<InstanceDto | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [transferTo, setTransferTo] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<string | null>(null);
  const [tab, setTab] = useState('todo');
  const [apps, setApps] = useState<PublishedAppDto[]>([]);
  const [appId, setAppId] = useState('');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});

  const showError = useCallback((error: unknown) => {
    message.error(error instanceof ApiClientError ? error.toDisplay() : String(error));
  }, []);

  // 切身份时可能有多个请求在飞，只认最后一次的结果，避免旧响应把新列表覆盖掉
  const requestSeq = useRef(0);
  const refresh = useCallback(async (user: string) => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    try {
      const [todo, doneList] = await Promise.all([fetchTodo(user), fetchDone(user)]);
      if (seq !== requestSeq.current) return;
      setTodos(todo);
      setDone(doneList);
      setOffline(null);
    } catch (error) {
      if (seq !== requestSeq.current) return;
      setTodos([]);
      setDone([]);
      setOffline(error instanceof ApiClientError ? error.toDisplay() : String(error));
    }
  }, []);

  useEffect(() => {
    void refresh(currentUser);
  }, [currentUser, refresh]);

  useEffect(() => {
    fetchPublishedApps()
      .then(setApps)
      .catch(() => {
        setApps([]);
      });
  }, []);

  useEffect(() => {
    fetchUsers()
      .then(setUsers)
      .catch(() => {
        setUsers([]);
      });
  }, []);

  const userLabel = (id: string) => users.find((item) => item.id === id)?.name ?? id;

  const openInstance = async (instanceId: string, taskId?: string) => {
    try {
      const instance = await fetchInstance(instanceId);
      setDetail(instance);
      setFormValues(instance.formData);
      setActiveTaskId(taskId ?? null);
      setComment('');
      setTransferTo(undefined);
    } catch (error) {
      showError(error);
    }
  };

  const currentTask = useMemo(() => {
    if (!detail) return undefined;
    if (activeTaskId) return detail.tasks.find((item) => item.id === activeTaskId);
    return detail.tasks.find((item) => item.assignee === currentUser && item.status === 'PENDING');
  }, [detail, activeTaskId, currentUser]);

  const act = async (action: TaskAction) => {
    if (!detail || !currentTask) {
      message.warning('当前实例没有需要你处理的任务');
      return;
    }
    setBusy(true);
    try {
      const updated = await actTask({
        taskId: currentTask.id,
        actor: currentUser,
        action,
        comment: comment.trim() || undefined,
        formData: formValues,
      });
      const full = await fetchInstance(updated.id);
      setDetail(full);
      setFormValues(full.formData);
      setActiveTaskId(null);
      setComment('');
      message.success(`已${LOG_TEXT[action] ?? '处理'}`);
      await refresh(currentUser);
    } catch (error) {
      showError(error);
      // 任务已被处理 / 不属于自己：刷新一下实例和列表，避免停在旧状态
      if (error instanceof ApiClientError && error.status >= 400) {
        await refresh(currentUser);
        await openInstance(detail.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const transfer = async () => {
    if (!detail || !currentTask) return;
    if (!transferTo) {
      message.warning('先选一个转交对象');
      return;
    }
    setBusy(true);
    try {
      const updated = await transferTask({
        taskId: currentTask.id,
        actor: currentUser,
        toUser: transferTo,
        comment: comment.trim() || undefined,
      });
      const full = await fetchInstance(updated.id);
      setDetail(full);
      setFormValues(full.formData);
      setActiveTaskId(null);
      setComment('');
      setTransferTo(undefined);
      message.success(`已转交给 ${userLabel(transferTo)}`);
      await refresh(currentUser);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (result: ValidationResult) => {
    if (!result.valid) {
      message.error(`表单校验未通过（${result.errors.length} 处），不会创建实例`);
      return;
    }
    setBusy(true);
    try {
      const selected = apps.find((item) => item.id === appId);
      const instance = await createInstance({
        title: selected?.name ?? '设备借用申请',
        applicant: currentUser,
        flowId: selected?.id,
        formData: result.values,
      });
      message.success(`已发起 ${instance.id}`);
      const full = await fetchInstance(instance.id);
      setDetail(full);
      setFormValues(full.formData);
      setTab('todo');
      await refresh(currentUser);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const todoList = (
    <>
      {todos.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前身份没有待办" />
      ) : (
        <List
          dataSource={todos}
          renderItem={(item) => (
            <List.Item
              actions={[
                <Button
                  key="open"
                  size="small"
                  type="primary"
                  onClick={() => void openInstance(item.instanceId, item.taskId)}
                >
                  处理
                </Button>,
              ]}
            >
              <List.Item.Meta
                title={
                  <Space size={8} wrap>
                    <Text strong>{item.title}</Text>
                    <Tag color="gold">{item.nodeName}</Tag>
                    {item.countersign ? (
                      <Tag color="blue">
                        会签 {item.countersign.approved}/{item.countersign.total} 已同意
                      </Tag>
                    ) : null}
                  </Space>
                }
                description={`${item.instanceId} · 发起人 ${userLabel(item.applicant)}`}
              />
            </List.Item>
          )}
        />
      )}
    </>
  );

  const doneList = (
    <List
      dataSource={done}
      locale={{ emptyText: '还没有处理过的任务' }}
      renderItem={(item) => (
        <List.Item
          actions={[
            <Button key="open" size="small" onClick={() => void openInstance(item.instanceId)}>
              查看
            </Button>,
          ]}
        >
          <List.Item.Meta
            title={
              <Space size={8} wrap>
                <Text strong>{item.title}</Text>
                <Tag>{item.nodeName}</Tag>
                <Tag color={TASK_STATUS_META[item.status]?.color}>
                  {TASK_STATUS_META[item.status]?.text ?? item.status}
                </Tag>
              </Space>
            }
            description={`${item.handledAt.slice(0, 19).replace('T', ' ')}${item.comment ? ` · ${item.comment}` : ''}`}
          />
        </List.Item>
      )}
    />
  );

  const selectedApp = apps.find((item) => item.id === appId);
  const detailSchema =
    (detail && apps.find((item) => item.id === detail.flowId)?.form) || DEVICE_BORROW_SCHEMA;
  const canAct = currentTask?.status === 'PENDING' && currentTask.assignee === currentUser;

  const applyCard = (
    <Card
      size="small"
      title="填表发起"
      extra={
        <Space size={6}>
          <Text type="secondary">应用</Text>
          <Select
            size="small"
            style={{ width: 240 }}
            value={appId}
            onChange={setAppId}
            options={[
              { value: '', label: '设备借用示例（内置）' },
              ...apps.map((app) => ({ value: app.id, label: `${app.name}（已发布）` })),
            ]}
          />
        </Space>
      }
    >
      <FormRenderer
        key={appId || 'builtin'}
        schema={selectedApp?.form ?? DEVICE_BORROW_SCHEMA}
        onResult={(result) => {
          void handleApply(result);
        }}
        submitText="发起申请"
      />
      <Text type="secondary">校验不通过时只提示，不会创建实例和待办。</Text>
    </Card>
  );

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {offline ? (
        <Alert
          type="warning"
          showIcon
          message="没连上运行服务"
          description={`先跑 pnpm dev（api 在 3000 端口）再回来试。${offline}`}
        />
      ) : null}

      <Card
        size="small"
        title={
          <Space>
            <Text strong>当前身份</Text>
            <Select
              size="small"
              style={{ width: 190 }}
              value={currentUser}
              options={users.map((user) => ({
                value: user.id,
                label: `${user.name}（${user.role}）`,
              }))}
              onChange={(value) => {
                setCurrentUser(value);
                setDetail(null);
                setActiveTaskId(null);
              }}
            />
          </Space>
        }
        extra={
          <Button size="small" loading={busy} onClick={() => void refresh(currentUser)}>
            刷新
          </Button>
        }
      >
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: 'todo', label: `待办（${todos.length}）`, children: todoList },
            { key: 'done', label: `已办（${done.length}）`, children: doneList },
            { key: 'apply', label: '发起申请', children: applyCard },
          ]}
        />
      </Card>

      <Drawer
        open={detail !== null}
        width={760}
        title={detail ? `实例 ${detail.id}` : ''}
        onClose={() => {
          setDetail(null);
          setActiveTaskId(null);
        }}
      >
        {detail ? (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions
              size="small"
              column={2}
              items={[
                { key: 'title', label: '标题', children: detail.title },
                { key: 'applicant', label: '发起人', children: userLabel(detail.applicant) },
                {
                  key: 'status',
                  label: '状态',
                  children: (
                    <Tag color={STATUS_META[detail.status].color}>
                      {STATUS_META[detail.status].text}
                    </Tag>
                  ),
                },
                {
                  key: 'node',
                  label: '当前节点',
                  children: detail.currentNodeId ?? '—',
                },
              ]}
            />

            <div>
              <Title level={5}>表单（字段权限来自当前节点）</Title>
              <FormRenderer
                key={`${detail.id}-${currentTask?.id ?? 'view'}`}
                schema={detailSchema}
                readOnly={!canAct}
                hideSubmit
                initialValues={detail.formData}
                fieldPermissions={detail.fieldPermissions}
                onValuesChange={(next) => setFormValues(next)}
              />
              {detail.fieldPermissions?.length ? (
                <Text type="secondary">
                  字段权限 · 只读：
                  {detail.fieldPermissions
                    .filter((item) => item.readonly)
                    .map((item) => item.field)
                    .join('、') || '无'}
                  ；隐藏：
                  {detail.fieldPermissions
                    .filter((item) => item.hidden)
                    .map((item) => item.field)
                    .join('、') || '无'}
                  ；可编辑：
                  {detail.fieldPermissions
                    .filter((item) => item.readonly === false && !item.hidden)
                    .map((item) => item.field)
                    .join('、') || '无'}
                </Text>
              ) : null}
            </div>

            <div>
              <Title level={5}>节点进度</Title>
              <Timeline
                items={detail.logs.map((log) => ({
                  color:
                    log.action === 'reject' || log.action === 'countersign-failed'
                      ? 'red'
                      : log.action === 'approve'
                        ? 'green'
                        : log.action === 'cc'
                          ? 'gray'
                          : 'blue',
                  children: `${log.nodeName} · ${LOG_TEXT[log.action] ?? log.action} · ${userLabel(log.actor)}${
                    log.comment ? `（${log.comment}）` : ''
                  }`,
                }))}
              />
            </div>

            <div>
              <Title level={5}>任务与会签</Title>
              <List
                size="small"
                dataSource={detail.tasks}
                renderItem={(task) => (
                  <List.Item>
                    <Space size={8} wrap>
                      <Tag>{task.nodeName}</Tag>
                      <Text>{userLabel(task.assignee)}</Text>
                      {task.transferredFrom ? (
                        <Tag color="purple">由 {userLabel(task.transferredFrom)} 转交</Tag>
                      ) : null}
                      <Tag>第 {task.batch} 批</Tag>
                      <Tag color={TASK_STATUS_META[task.status]?.color}>
                        {TASK_STATUS_META[task.status]?.text ?? task.status}
                      </Tag>
                    </Space>
                  </List.Item>
                )}
              />
            </div>

            <div>
              <Title level={5}>抄送记录</Title>
              {detail.ccRecords.length === 0 ? (
                <Text type="secondary">没有抄送</Text>
              ) : (
                <List
                  size="small"
                  dataSource={detail.ccRecords}
                  renderItem={(record) => (
                    <List.Item>
                      <Space size={8} wrap>
                        <Tag color="gray">{record.nodeName}</Tag>
                        <Text>{record.recipients.map(userLabel).join('、')}</Text>
                        <Text type="secondary">{record.at.slice(0, 19).replace('T', ' ')}</Text>
                      </Space>
                    </List.Item>
                  )}
                />
              )}
            </div>

            {canAct ? (
              <>
                <Divider />
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  <Text strong>
                    以 {userLabel(currentUser)} 的身份处理「{currentTask.nodeName}」
                  </Text>
                  <Input.TextArea
                    rows={2}
                    value={comment}
                    placeholder="审批意见（可空）"
                    onChange={(event) => setComment(event.target.value)}
                  />
                  <Space wrap>
                    <Button type="primary" loading={busy} onClick={() => void act('approve')}>
                      同意
                    </Button>
                    <Button danger loading={busy} onClick={() => void act('reject')}>
                      驳回
                    </Button>
                    <Button loading={busy} onClick={() => void act('abstain')}>
                      弃权
                    </Button>
                  </Space>
                  <Space wrap>
                    <Select
                      size="small"
                      style={{ width: 180 }}
                      placeholder="转交给…"
                      value={transferTo}
                      options={users
                        .filter((user) => user.id !== currentUser)
                        .map((user) => ({ value: user.id, label: `${user.name}（${user.role}）` }))}
                      onChange={setTransferTo}
                    />
                    <Button size="small" loading={busy} onClick={() => void transfer()}>
                      转交
                    </Button>
                  </Space>
                </Space>
              </>
            ) : null}
          </Space>
        ) : null}
      </Drawer>
    </Space>
  );
}
