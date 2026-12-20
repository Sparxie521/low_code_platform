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
import type { FormSchema } from '@lowcode/dsl-schema';

import { ApiClientError } from '../api/errors';
import {
  acceptPlatformTransfer,
  actPlatformTask,
  getPlatformDetail,
  getPlatformDone,
  getPlatformForm,
  getPlatformPublishedCurrent,
  getPlatformTodo,
  listPlatformFlows,
  listPlatformTransfers,
  listPlatformUsers,
  rejectPlatformTransfer,
  startPlatformInstance,
  transferPlatformTask,
  withdrawPlatformInstance,
  type PlatformAction,
  type PlatformDetail,
  type PlatformDoneRow,
  type PlatformAuditLog,
  type PlatformCcRecord,
  type PlatformFlow,
  type PlatformForm,
  type PlatformTask,
  type PlatformTodoTask,
  type PlatformTransferRequest,
  type PlatformUser,
} from '../api/platform';
import { FormRenderer } from '../renderer/FormRenderer';
import type { ValidationResult } from '../renderer/validate';

const { Text, Title } = Typography;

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

const LOG_ACTION_TEXT: Record<string, string> = {
  TASK_APPROVAL: '审批',
  DELEGATED_APPROVAL: '代理审批',
  LATE_APPROVAL: '迟到意见（仅记日志）',
  TRANSFER_CREATE: '发起转交',
  TRANSFER_ACCEPT: '接受转交',
  TRANSFER_REJECT: '拒绝转交',
  TRANSFER_EXPIRED: '转交到期退回',
  INSTANCE_START: '发起',
  INSTANCE_WITHDRAWN: '撤销申请',
  TASK_APPROVAL_WITH_FORM: '审批（带字段修改）',
};

function describeLog(
  log: PlatformAuditLog,
  userLabel: (name: string | undefined | null) => string,
) {
  const parts: string[] = [];
  const detail =
    log.detail && typeof log.detail === 'object' && !Array.isArray(log.detail)
      ? (log.detail as Record<string, unknown>)
      : undefined;
  if (detail?.action) {
    const act = String(detail.action);
    parts.push(ACTION_TEXT[act as PlatformAction] ?? act);
  }
  if (detail?.nodeId) parts.push(`节点 ${String(detail.nodeId)}`);
  if (detail?.principal && detail.principal !== log.actorId) {
    parts.push(`原审批人 ${userLabel(String(detail.principal))}`);
  }
  if (detail?.toUser) parts.push(`转给 ${userLabel(String(detail.toUser))}`);
  if (detail?.comment) parts.push(`意见：${String(detail.comment)}`);
  if (detail?.reason) parts.push(`原因：${String(detail.reason)}`);
  for (const [key, value] of Object.entries(detail ?? {})) {
    if (['action', 'nodeId', 'principal', 'toUser', 'comment', 'reason'].includes(key)) continue;
    if (value === null || value === undefined || value === '') continue;
    parts.push(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
  }
  const title = LOG_ACTION_TEXT[log.action] ?? log.action;
  return `${title}${parts.length > 0 ? ` · ${parts.join(' · ')}` : ''}`;
}

function errorText(error: unknown): string {
  return error instanceof ApiClientError ? error.toDisplay() : String(error);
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
 * 运行页（MySQL / Prisma 版）：发起、待办、已办、详情、审批、转交全部走 /platform-api。
 * 身份通过 x-user-id 传给 apps/server（3001），数据落 MySQL。
 */
export function MySQLRuntimePage() {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [currentUser, setCurrentUser] = useState<string>(() => {
    try {
      return localStorage.getItem('workspace_current_user') || 'u-1001';
    } catch {
      return 'u-1001';
    }
  });
  const [flows, setFlows] = useState<PlatformFlow[]>([]);
  const [forms, setForms] = useState<Record<number, PlatformForm>>({});
  /** 已发布快照（key=flowId）：填报页/详情优先用它而不是草稿字段（R22） */
  const [publishedForms, setPublishedForms] = useState<Record<number, PlatformForm>>({});
  const [flowId, setFlowId] = useState<number | undefined>(undefined);
  const [todos, setTodos] = useState<PlatformTodoTask[]>([]);
  const [done, setDone] = useState<PlatformDoneRow[]>([]);
  const [transfers, setTransfers] = useState<PlatformTransferRequest[]>([]);
  const [detail, setDetail] = useState<PlatformDetail | null>(null);
  const [comment, setComment] = useState('');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [transferTo, setTransferTo] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<string | null>(null);
  const [tab, setTab] = useState('todo');

  const seqRef = useRef(0);

  const refresh = useCallback(async (user: string) => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    try {
      const [todoRows, doneRows, inbox] = await Promise.all([
        getPlatformTodo(user),
        getPlatformDone(user),
        listPlatformTransfers(user),
      ]);
      if (seq !== seqRef.current) return;
      // my-todo 已直接带 taskId/title/nodeName/applicant/formData/delegated，不再逐条查详情
      setTodos(
        todoRows.map((task) => ({
          ...task,
          title: task.title ?? `申请 #${task.instanceId}`,
          nodeName: task.nodeName ?? task.nodeId,
        })),
      );
      setDone(doneRows);
      setTransfers(inbox);
      setOffline(null);
    } catch (error) {
      if (seq !== seqRef.current) return;
      setTodos([]);
      setDone([]);
      setTransfers([]);
      setOffline(errorText(error));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [userList, flowList] = await Promise.all([listPlatformUsers(), listPlatformFlows()]);
        if (cancelled) return;
        setUsers(userList);
        setFlows(flowList);
        if (userList.length > 0 && !userList.some((user) => user.username === currentUser)) {
          setCurrentUser(userList[0]!.username);
        }
        const loaded: Record<number, PlatformForm> = {};
        await Promise.all(
          [...new Set(flowList.map((flow) => flow.formRef))].map(async (formRef) => {
            try {
              loaded[formRef] = await getPlatformForm(formRef);
            } catch {
              // 表单读不到时该应用暂不可发起
            }
          }),
        );
        // R22：填报页按已发布快照渲染，草稿里未发布的字段改动不能出现在表单上
        const published: Record<number, PlatformForm> = {};
        await Promise.all(
          flowList.map(async (flow) => {
            const current = await getPlatformPublishedCurrent(flow.id);
            const snapshot = current?.formSnapshot;
            if (snapshot && Array.isArray(snapshot.fields)) {
              published[flow.id] = {
                id: flow.id,
                name: flow.name,
                dslJson: snapshot as PlatformForm['dslJson'],
              };
            }
          }),
        );
        if (cancelled) return;
        setForms(loaded);
        setPublishedForms(published);
        if (flowList.length > 0) setFlowId(flowList[0]!.id);
      } catch (error) {
        if (!cancelled) setOffline(errorText(error));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refresh(currentUser);
  }, [currentUser, refresh]);

  const userLabel = (username: string | undefined | null) => {
    if (!username) return '—';
    const user = users.find((item) => item.username === username);
    return user?.realName ? `${user.realName}（${username}）` : username;
  };

  const openDetail = async (instanceId: number) => {
    try {
      const next = await getPlatformDetail(instanceId);
      setDetail(next);
      setFormValues(next.instance.formSnapshot ?? {});
      setComment('');
      setTransferTo(undefined);
    } catch (error) {
      message.error(errorText(error));
    }
  };

  const nodeNameOf = (nodeId: string | null | undefined) => {
    if (!nodeId) return '—';
    const snapshot = detail?.flowSnapshot ?? detail?.instance.flowSnapshot;
    return snapshot?.nodes?.find((node) => node.id === nodeId)?.name ?? nodeId;
  };

  // 本人待办，或 my-todo 里标记为 delegated 的代理待办（assignee 是委托人）
  const canActOnTask = useCallback(
    (task: PlatformTask) => {
      if (task.status !== 'PENDING') return false;
      if (task.assignee === currentUser) return true;
      return todos.some(
        (item) =>
          item.delegated === true &&
          item.instanceId === task.instanceId &&
          item.nodeId === task.nodeId &&
          item.assignee === task.assignee,
      );
    },
    [currentUser, todos],
  );

  const activeTask = useMemo(
    () => detail?.tasks.find(canActOnTask) ?? undefined,
    [detail, canActOnTask],
  );

  const detailSchema = useMemo(() => {
    if (!detail) return undefined;
    const flow = flows.find((item) => item.id === detail.instance.flowDefId);
    // 已发布快照优先（R22）；未发布过的流程退回当前表单定义
    const form = flow ? (publishedForms[flow.id] ?? forms[flow.formRef]) : undefined;
    return form ? toFormSchema(form) : undefined;
  }, [detail, flows, forms, publishedForms]);

  const act = async (action: PlatformAction) => {
    if (!detail || !activeTask) {
      message.warning('当前实例没有需要你处理的待办');
      return;
    }
    setBusy(true);
    try {
      // 未改动字段原样回传即可（后端只校验发生变化的字段）；可编辑字段必须显式 readonly:false
      const payload = { ...(detail.instance.formSnapshot ?? {}), ...formValues };
      // 4f5fa68：act 响应统一带 taskId 和 result，并保留原顶层字段；此处仍按原 instanceId 刷新详情
      const fresh = await actPlatformTask({
        taskId: activeTask.taskId ?? activeTask.id,
        actor: currentUser,
        action,
        formData: payload,
        comment: comment.trim() || undefined,
      });
      void fresh;
      message.success(`已${ACTION_TEXT[action]}`);
      setComment('');
      await refresh(currentUser);
      const nextDetail = await getPlatformDetail(detail.instance.id);
      setDetail(nextDetail);
      setFormValues(nextDetail.instance.formSnapshot ?? {});
    } catch (error) {
      message.error(errorText(error));
      await refresh(currentUser);
      try {
        setDetail(await getPlatformDetail(detail.instance.id));
      } catch {
        // 忽略重查失败
      }
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await withdrawPlatformInstance(currentUser, detail.instance.id);
      message.success('已撤销申请');
      await refresh(currentUser);
      const next = await getPlatformDetail(detail.instance.id);
      setDetail(next);
      setFormValues(next.instance.formSnapshot ?? {});
    } catch (error) {
      message.error(errorText(error));
      try {
        setDetail(await getPlatformDetail(detail.instance.id));
      } catch {
        // 忽略重查失败
      }
    } finally {
      setBusy(false);
    }
  };

  const transfer = async () => {
    if (!detail || !activeTask) return;
    if (!transferTo) {
      message.warning('先选择转交对象');
      return;
    }
    setBusy(true);
    try {
      const result = await transferPlatformTask({
        taskId: activeTask.id,
        actor: currentUser,
        targetUser: transferTo,
        reason: comment.trim() || undefined,
      });
      message.success(result.message ?? '转交申请已发出');
      setComment('');
      setTransferTo(undefined);
      await refresh(currentUser);
      setDetail(await getPlatformDetail(detail.instance.id));
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const acceptTransfer = async (transferId: number) => {
    setBusy(true);
    try {
      const result = await acceptPlatformTransfer(currentUser, transferId);
      message.success(result.message ?? '已接受转交');
      await refresh(currentUser);
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const rejectTransfer = async (transferId: number) => {
    setBusy(true);
    try {
      const result = await rejectPlatformTransfer(currentUser, transferId);
      message.success(result.message ?? '已拒绝转交');
      await refresh(currentUser);
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (result: ValidationResult) => {
    if (!result.valid) {
      message.error(`表单校验未通过（${result.errors.length} 处），不会创建实例`);
      return;
    }
    if (!flowId) {
      message.warning('请先选择要发起的应用');
      return;
    }
    setBusy(true);
    try {
      const instance = await startPlatformInstance({
        flowDefId: flowId,
        formData: result.values,
        actor: currentUser,
      });
      message.success(`已发起实例 #${instance.id}`);
      await refresh(currentUser);
      setDetail(await getPlatformDetail(instance.id));
      setTab('todo');
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const selectedFlow = flows.find((flow) => flow.id === flowId);
  const applyForm = selectedFlow
    ? (publishedForms[selectedFlow.id] ?? forms[selectedFlow.formRef])
    : undefined;
  const applySchema = selectedFlow
    ? toFormSchema(applyForm ?? { id: 0, name: selectedFlow.name, dslJson: {} })
    : undefined;

  const todoList = (
    <>
      {transfers.length > 0 ? (
        <Card size="small" title={`转交请求（${transfers.length}）`} style={{ marginBottom: 12 }}>
          <List
            size="small"
            dataSource={transfers}
            renderItem={(item) => (
              <List.Item
                actions={[
                  <Button
                    key="accept"
                    size="small"
                    type="primary"
                    loading={busy}
                    onClick={() => void acceptTransfer(item.id)}
                  >
                    接受
                  </Button>,
                  <Button
                    key="reject"
                    size="small"
                    danger
                    loading={busy}
                    onClick={() => void rejectTransfer(item.id)}
                  >
                    拒绝
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  title={`实例 #${item.task?.instanceId ?? '?'} · 转交任务 #${item.taskId}`}
                  description={`来自 ${userLabel(item.fromUser)}${item.reason ? `：${item.reason}` : ''}${item.expiresAt ? ` · 到期 ${String(item.expiresAt).slice(0, 19).replace('T', ' ')}` : ''}`}
                />
              </List.Item>
            )}
          />
        </Card>
      ) : null}
      {todos.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前身份没有待办" />
      ) : (
        <List
          dataSource={todos}
          renderItem={(task) => (
            <List.Item
              actions={[
                <Button
                  key="open"
                  size="small"
                  type="primary"
                  onClick={() => void openDetail(task.instanceId)}
                >
                  处理
                </Button>,
              ]}
            >
              <List.Item.Meta
                title={
                  <Space size={8} wrap>
                    <Text strong>{task.title}</Text>
                    <Tag color="gold">{task.nodeName}</Tag>
                    <Tag>实例 #{task.instanceId}</Tag>
                  </Space>
                }
                description={`任务 #${task.taskId ?? task.id} · 第 ${task.batch} 批 · 处理人 ${userLabel(task.assignee)}${task.delegated ? ' · 代理待办' : ''}${task.applicant ? ` · 发起人 ${userLabel(task.applicant)}` : ''}`}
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
            <Button
              key="open"
              size="small"
              onClick={() => void openDetail(Number(item.instanceId))}
            >
              查看
            </Button>,
          ]}
        >
          <List.Item.Meta
            title={
              <Space size={8} wrap>
                <Text strong>{item.title}</Text>
                <Tag>{item.nodeName}</Tag>
                <Tag color={TASK_STATUS[item.status]?.color ?? 'default'}>
                  {TASK_STATUS[item.status]?.text ?? item.status}
                </Tag>
              </Space>
            }
            description={`实例 #${item.instanceId} · ${String(item.handledAt).slice(0, 19).replace('T', ' ')}${item.comment ? ` · 意见：${item.comment}` : ''}`}
          />
        </List.Item>
      )}
    />
  );

  const applyCard = (
    <Card
      size="small"
      title="填表发起"
      extra={
        <Space size={6}>
          <Text type="secondary">应用</Text>
          <Select
            size="small"
            style={{ width: 260 }}
            value={flowId}
            showSearch
            optionFilterProp="label"
            placeholder="选择已保存的流程（可输入搜索）"
            onChange={setFlowId}
            options={flows.map((flow) => ({
              value: flow.id,
              label: `${flow.name}（#${flow.id}）`,
            }))}
          />
        </Space>
      }
    >
      {applySchema && applySchema.fields.length > 0 ? (
        <FormRenderer
          key={`${flowId ?? 'none'}`}
          schema={applySchema}
          onResult={(result) => {
            void handleApply(result);
          }}
          submitText="发起申请"
        />
      ) : (
        <Empty description="MySQL 里还没有可用流程，请先在「流程」里保存并发布" />
      )}
      <Text type="secondary">发起人：{userLabel(currentUser)}；校验不通过时不会创建实例。</Text>
    </Card>
  );

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {offline ? (
        <Alert
          type="warning"
          showIcon
          message="没连上 MySQL 后端（/platform-api）"
          description={`请确认 apps/server（3001）与 MySQL 已启动。${offline}`}
        />
      ) : null}

      <Card
        size="small"
        title={
          <Space>
            <Text strong>当前身份</Text>
            <Select
              size="small"
              style={{ width: 220 }}
              value={currentUser}
              options={users.map((user) => ({
                value: user.username,
                label: user.realName ? `${user.realName}（${user.username}）` : user.username,
              }))}
              onChange={(value) => {
                try {
                  localStorage.setItem('workspace_current_user', value);
                } catch {
                  // 忽略本地存储失败
                }
                setCurrentUser(value);
                setDetail(null);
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
        title={detail ? `实例 #${detail.instance.id}` : ''}
        onClose={() => setDetail(null)}
      >
        {detail ? (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            {detail.instance.status === 'RUNNING' && detail.instance.startedBy === currentUser ? (
              <Space wrap>
                <Button danger size="small" loading={busy} onClick={() => void withdraw()}>
                  撤销申请
                </Button>
                <Text type="secondary">
                  仅发起人可撤销运行中的实例；撤销后状态为「已撤销」，所有待办取消。
                </Text>
              </Space>
            ) : null}

            <Descriptions
              size="small"
              column={2}
              items={[
                { key: 'id', label: '实例', children: `#${detail.instance.id}` },
                {
                  key: 'status',
                  label: '状态',
                  children: (
                    <Tag color={INSTANCE_STATUS[detail.instance.status]?.color ?? 'default'}>
                      {INSTANCE_STATUS[detail.instance.status]?.text ?? detail.instance.status}
                    </Tag>
                  ),
                },
                {
                  key: 'node',
                  label: '当前节点',
                  children: nodeNameOf(detail.instance.currentNode),
                },
                {
                  key: 'starter',
                  label: '发起人',
                  children: userLabel(detail.instance.startedBy),
                },
                {
                  key: 'finishedAt',
                  label: '终结时间',
                  children: detail.instance.finishedAt
                    ? new Date(detail.instance.finishedAt).toLocaleString()
                    : '—',
                },
                { key: 'flow', label: '流程', children: `#${detail.instance.flowDefId}` },
                {
                  key: 'version',
                  label: '版本',
                  children: detail.publishedVersion?.version ?? detail.instance.flowVersion ?? '—',
                },
              ]}
            />

            <div>
              <Title level={5}>表单数据</Title>
              {detailSchema ? (
                <FormRenderer
                  key={`${detail.instance.id}-${activeTask?.id ?? 'view'}-${detail.fieldPermissions?.length ?? 0}`}
                  schema={detailSchema}
                  readOnly={!activeTask}
                  hideSubmit
                  fieldPermissions={detail.fieldPermissions}
                  initialValues={detail.instance.formSnapshot ?? {}}
                  onValuesChange={(next) => setFormValues((prev) => ({ ...prev, ...next }))}
                />
              ) : (
                <pre className="json-block">
                  {JSON.stringify(detail.instance.formSnapshot ?? {}, null, 2)}
                </pre>
              )}
            </div>

            {detail.fieldPermissions && detail.fieldPermissions.length > 0 ? (
              <Text type="secondary">
                当前节点字段权限 · 只读：
                {detail.fieldPermissions
                  .filter((item) => item.readonly === true)
                  .map((item) => item.field)
                  .join('、') || '无'}
                ；隐藏：
                {detail.fieldPermissions
                  .filter((item) => item.hidden === true)
                  .map((item) => item.field)
                  .join('、') || '无'}
                ；可编辑：
                {detail.fieldPermissions
                  .filter((item) => item.readonly === false && !item.hidden)
                  .map((item) => item.field)
                  .join('、') || '无'}
              </Text>
            ) : null}

            <div>
              <Title level={5}>节点进度与任务记录</Title>
              <Timeline
                items={detail.tasks.map((task) => ({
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
                  }${task.originAssignee ? `（原 ${userLabel(task.originAssignee)}）` : ''} · 第 ${task.batch} 批${
                    task.comment ? ` · 意见：${task.comment}` : ''
                  }`,
                }))}
              />
            </div>

            <div>
              <Title level={5}>审批记录</Title>
              {detail.logs && detail.logs.length > 0 ? (
                <Timeline
                  items={detail.logs.map((log, index) => ({
                    key: `${log.id ?? index}`,
                    color:
                      log.action === 'LATE_APPROVAL'
                        ? 'gray'
                        : log.action === 'TASK_APPROVAL' || log.action === 'DELEGATED_APPROVAL'
                          ? 'green'
                          : 'blue',
                    children: `${String(log.createdAt).slice(0, 19).replace('T', ' ')} · ${userLabel(log.actorId)} · ${describeLog(log, userLabel)}`,
                  }))}
                />
              ) : (
                <Text type="secondary">暂无审批记录</Text>
              )}
            </div>

            <div>
              <Title level={5}>抄送记录</Title>
              {Array.isArray(detail.ccRecords) && detail.ccRecords.length > 0 ? (
                <List
                  size="small"
                  dataSource={detail.ccRecords as PlatformCcRecord[]}
                  renderItem={(record) => (
                    <List.Item>
                      <Space size={8} wrap>
                        <Tag>{record.nodeName ?? record.nodeId ?? '抄送'}</Tag>
                        <Text>
                          {(record.recipients ?? []).map((name) => userLabel(name)).join('、') ||
                            '—'}
                        </Text>
                        <Text type="secondary">
                          {String(record.at ?? '')
                            .slice(0, 19)
                            .replace('T', ' ')}
                        </Text>
                      </Space>
                    </List.Item>
                  )}
                />
              ) : (
                <Text type="secondary">无抄送</Text>
              )}
            </div>

            {activeTask ? (
              <>
                <Divider />
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  <Text strong>
                    {activeTask.assignee !== currentUser
                      ? `以 ${userLabel(currentUser)} 的身份代理 ${userLabel(activeTask.assignee)} 处理「${nodeNameOf(activeTask.nodeId)}」`
                      : `以 ${userLabel(currentUser)} 的身份处理「${nodeNameOf(activeTask.nodeId)}」`}
                  </Text>
                  <Input.TextArea
                    rows={2}
                    value={comment}
                    placeholder="审批意见 / 转交原因（可空）"
                    onChange={(event) => setComment(event.target.value)}
                  />
                  <Space wrap>
                    <Button type="primary" loading={busy} onClick={() => void act('APPROVED')}>
                      同意
                    </Button>
                    <Button danger loading={busy} onClick={() => void act('REJECTED')}>
                      驳回
                    </Button>
                    <Button loading={busy} onClick={() => void act('ABSTAINED')}>
                      弃权
                    </Button>
                  </Space>
                  <Space wrap>
                    <Select
                      size="small"
                      style={{ width: 200 }}
                      placeholder="转交给…"
                      value={transferTo}
                      options={users
                        .filter((user) => user.username !== currentUser)
                        .map((user) => ({
                          value: user.username,
                          label: user.realName
                            ? `${user.realName}（${user.username}）`
                            : user.username,
                        }))}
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
