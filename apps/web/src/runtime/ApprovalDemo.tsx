import { useCallback, useEffect, useRef, useState } from 'react';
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
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';

import { DEVICE_BORROW_SCHEMA } from '../model/examples';
import { FormRenderer } from '../renderer/FormRenderer';
import type { ValidationResult } from '../renderer/validate';
import {
  actTask,
  createInstance,
  fetchInstance,
  fetchPublishedApps,
  fetchTodo,
  type InstanceDto,
  type PublishedApp,
  type TodoItemDto,
} from '../api/workflow';

const { Text, Title } = Typography;

const USERS = [
  { label: '张老师（导师）', value: 'zhang' },
  { label: '李主任（院系）', value: 'li' },
  { label: '王管理员（设备）', value: 'wang' },
  { label: '赵老师（设备负责人）', value: 'zhao' },
];

const STATUS_TAG = {
  RUNNING: { color: 'gold', text: '审批中' },
  COMPLETED: { color: 'green', text: '已完成' },
  REJECTED: { color: 'red', text: '已驳回' },
} as const;

/**
 * 审批链路演示页：表单 → 发起实例 → 切账号看待办 → 同意/驳回 → 实例流转。
 * 后端在 apps/api（内存存储，重启清空）；没起后端时页面会给出提示。
 */
export function ApprovalDemo() {
  const [apps, setApps] = useState<PublishedApp[]>([]);
  const [appId, setAppId] = useState('flow-device-borrow');
  const [currentUser, setCurrentUser] = useState('zhang');
  const [todos, setTodos] = useState<TodoItemDto[]>([]);
  const [activeInstance, setActiveInstance] = useState<InstanceDto | null>(null);
  const [comment, setComment] = useState('');
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const todoRequest = useRef(0);
  const selectedApp = apps.find((app) => app.id === appId);
  const schema = selectedApp?.form ?? DEVICE_BORROW_SCHEMA;
  const accounts = selectedApp
    ? selectedApp.approvers.map(
        (id) => USERS.find((user) => user.value === id) ?? { label: id, value: id },
      )
    : USERS;

  const refreshApps = useCallback(async () => {
    try {
      setApps(await fetchPublishedApps());
    } catch {
      message.error('无法读取已发布的应用，请检查后端连接。');
    }
  }, []);

  useEffect(() => {
    void refreshApps();
  }, [refreshApps]);

  const refreshTodo = useCallback(
    async (user: string) => {
      const requestId = ++todoRequest.current;
      try {
        const items = await fetchTodo(user);
        if (requestId !== todoRequest.current) return;
        setTodos(items.filter((item) => item.flowId === appId));
        setOffline(false);
      } catch {
        if (requestId !== todoRequest.current) return;
        setTodos([]);
        setOffline(true);
      }
    },
    [appId],
  );

  useEffect(() => {
    void refreshTodo(currentUser);
  }, [currentUser, refreshTodo]);

  /** 表单校验通过后直接发起（表单里的提交按钮就是「发起申请」） */
  const handleResult = async (result: ValidationResult) => {
    if (!result.valid || busy) return;
    setBusy(true);
    try {
      const instance = await createInstance({
        title: selectedApp?.name ?? schema.name,
        flowId: selectedApp?.id,
        applicant: 'yuhe',
        formData: result.values,
      });
      setActiveInstance(instance);
      message.success(
        `已发起：${instance.id}，当前停在「${instance.tasks[0]?.nodeName ?? '结束'}」`,
      );
      await refreshTodo(currentUser);
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openInstance = async (instanceId: string) => {
    try {
      setActiveInstance(await fetchInstance(instanceId));
    } catch (error) {
      message.error((error as Error).message);
    }
  };

  const act = async (action: 'approve' | 'reject') => {
    if (!activeInstance) return;
    const task = activeInstance.tasks.find(
      (item) => item.assignee === currentUser && item.status === 'PENDING',
    );
    if (!task) {
      message.warning(`${currentUser} 在这条流程上没有待办`);
      return;
    }
    setBusy(true);
    try {
      const instance = await actTask({
        taskId: task.id,
        actor: currentUser,
        action,
        comment: comment.trim() || undefined,
      });
      setActiveInstance(instance);
      setComment('');
      message.success(action === 'approve' ? '已同意' : '已驳回');
      await refreshTodo(currentUser);
    } catch (error) {
      const text = (error as Error).message;
      message.error(text);
      // 后端重启过 → 内存里的实例没了，页面上的任务 id 就失效了
      if (text.includes('不存在')) {
        setActiveInstance(null);
        await refreshTodo(currentUser);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title="运行应用">
        <Space wrap>
          <Select
            aria-label="选择应用"
            value={appId}
            disabled={busy}
            style={{ minWidth: 220 }}
            options={[
              { value: 'flow-device-borrow', label: '设备借用（示例）' },
              ...apps.map((app) => ({
                value: app.id,
                label: app.name,
              })),
            ]}
            onChange={(next: string) => {
              setAppId(next);
              setCurrentUser(apps.find((app) => app.id === next)?.approvers[0] ?? 'zhang');
              setActiveInstance(null);
              setTodos([]);
              setComment('');
            }}
          />
          <Button onClick={() => void refreshApps()}>刷新应用</Button>
        </Space>
      </Card>

      {offline ? (
        <Alert
          type="warning"
          showIcon
          message="没连上后端"
          description="先跑 pnpm dev（api 在 3000 端口）再回来试；单独跑前端时这个页面只能看，不能发起。"
        />
      ) : null}

      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <Card size="small" title="① 填表单并发起">
            <FormRenderer
              key={appId}
              schema={schema}
              onResult={(result) => {
                void handleResult(result);
              }}
              submitText="发起申请"
              submitting={busy}
            />
            <Text type="secondary">填完必填项点「发起申请」，表单校验通过后才会真正建单。</Text>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            size="small"
            title="② 当前账号的待办"
            extra={
              <Select
                size="small"
                style={{ width: 170 }}
                value={currentUser}
                options={accounts}
                disabled={busy}
                onChange={(value) => {
                  setCurrentUser(value);
                  setActiveInstance(null);
                }}
              />
            }
          >
            {todos.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个账号没有待办" />
            ) : (
              <List
                dataSource={todos}
                renderItem={(item) => (
                  <List.Item
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      void openInstance(item.instanceId);
                    }}
                  >
                    <List.Item.Meta
                      title={
                        <Space size={8}>
                          <Text strong>{item.title}</Text>
                          <Tag color="gold">{item.nodeName}</Tag>
                          {item.countersign ? (
                            <Tag color="blue">
                              会签 {item.countersign.approved}/{item.countersign.total} 已同意
                            </Tag>
                          ) : null}
                        </Space>
                      }
                      description={`${item.instanceId} · 发起人 ${item.applicant}`}
                    />
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>

      {activeInstance ? (
        <Card
          size="small"
          title={`③ 实例 ${activeInstance.id}`}
          extra={
            <Tag color={STATUS_TAG[activeInstance.status].color}>
              {STATUS_TAG[activeInstance.status].text}
            </Tag>
          }
        >
          <Descriptions
            size="small"
            column={2}
            items={[
              { key: 'title', label: '标题', children: activeInstance.title },
              { key: 'applicant', label: '发起人', children: activeInstance.applicant },
              { key: 'current', label: '当前节点', children: activeInstance.currentNodeId ?? '—' },
              {
                key: 'form',
                label: '表单数据',
                children: formatFormData(activeInstance.formData, schema.fields),
              },
            ]}
          />

          <Title level={5} style={{ marginTop: 16 }}>
            审批记录
          </Title>
          <Timeline
            items={activeInstance.logs.map((log) => ({
              color: log.action === 'reject' ? 'red' : log.action === 'approve' ? 'green' : 'blue',
              children: `${log.nodeName} · ${log.actor} · ${ACTION_TEXT[log.action]}${
                log.comment ? `（${log.comment}）` : ''
              }`,
            }))}
          />

          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            <List
              size="small"
              dataSource={activeInstance.tasks}
              renderItem={(task) => (
                <List.Item>
                  <Space size={8}>
                    <Tag>{task.nodeName}</Tag>
                    <Text>{task.assignee}</Text>
                    <Tag
                      color={
                        task.status === 'PENDING'
                          ? 'gold'
                          : task.status === 'APPROVED'
                            ? 'green'
                            : 'red'
                      }
                    >
                      {task.status}
                    </Tag>
                  </Space>
                </List.Item>
              )}
            />
            <Input.TextArea
              rows={2}
              value={comment}
              placeholder="审批意见（可空）"
              onChange={(event) => setComment(event.target.value)}
            />
            <Space>
              <Button type="primary" loading={busy} onClick={() => void act('approve')}>
                同意
              </Button>
              <Button danger loading={busy} onClick={() => void act('reject')}>
                驳回
              </Button>
              <Text type="secondary">
                以「{accounts.find((u) => u.value === currentUser)?.label}」的身份操作
              </Text>
            </Space>
          </Space>
        </Card>
      ) : null}
    </Space>
  );
}

const ACTION_TEXT: Record<string, string> = {
  start: '发起',
  approve: '同意',
  reject: '驳回',
  'countersign-done': '会签完成',
};

function formatFormData(
  formData: Record<string, unknown>,
  fields: PublishedApp['form']['fields'],
): string {
  return Object.entries(formData)
    .filter(([, value]) => value !== undefined && value !== '' && value !== null)
    .map(
      ([key, value]) =>
        `${fields.find((field) => field.name === key)?.label ?? key}：${typeof value === 'object' ? JSON.stringify(value) : String(value)}`,
    )
    .join('，');
}
