import { useState } from 'react';
import {
  Button,
  Card,
  Col,
  Descriptions,
  Input,
  List,
  Row,
  Select,
  Space,
  Tag,
  Timeline,
  Typography,
  message,
  Empty,
} from 'antd';

import { DEVICE_BORROW_SCHEMA } from '../model/examples';
import { FormRenderer } from '../renderer/FormRenderer';

const { Text } = Typography;

interface PublishedApp {
  id: string;
  name: string;
  description?: string;
}

interface TodoItem {
  id: string;
  title: string;
  applicant: string;
  node: string;
  countersign?: { approved: number; total: number };
  submittedAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

const DEFAULT_APPS: PublishedApp[] = [
  { id: 'device-borrow', name: '设备借用审批', description: '价值 5 万以下导师审批，5 万以上走院系领导' },
  { id: 'leave', name: '请假审批', description: '3 天以内导师批，超过 3 天需要院系领导' },
  { id: 'expense', name: '费用报销', description: '500 以内导师，500-2000 财务主管，2000+ 院长' },
];

const INITIAL_TODOS: TodoItem[] = [
  {
    id: 'INS-2026-001',
    title: '设备借用申请 · 投影仪',
    applicant: '尉贺',
    node: '导师审批',
    submittedAt: '11-08 10:24',
    status: 'pending',
  },
  {
    id: 'INS-2026-002',
    title: '设备借用申请 · 示波器',
    applicant: '宗美旭',
    node: '会签（管理员 + 设备负责人）',
    countersign: { approved: 2, total: 3 },
    submittedAt: '11-08 09:12',
    status: 'pending',
  },
  {
    id: 'INS-2026-003',
    title: '设备借用申请 · 3D 打印机',
    applicant: '于宏越',
    node: '院系审批',
    submittedAt: '11-07 16:40',
    status: 'approved',
  },
];

const STATUS_TAG: Record<TodoItem['status'], { color: string; text: string }> = {
  pending: { color: 'gold', text: '待审批' },
  approved: { color: 'green', text: '已通过' },
  rejected: { color: 'red', text: '已驳回' },
};

/** 待办中心 + 审批详情 */
export function TodoPage() {
  const [apps] = useState<PublishedApp[]>(DEFAULT_APPS);
  const [todos, setTodos] = useState<TodoItem[]>(INITIAL_TODOS);
  const [activeId, setActiveId] = useState<string | null>(INITIAL_TODOS[1]?.id ?? null);
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const active = todos.find((item) => item.id === activeId) ?? null;

  const refreshTodo = async () => {
    setLoading(true);
    await new Promise((r) => setTimeout(r, 400));
    // 随机打乱待办顺序模拟"刷新"
    setTodos([...todos].sort(() => Math.random() - 0.5));
    setLoading(false);
    message.success('已从后端同步最新待办');
  };

  const handleLaunchInstance = async (appId: string) => {
    const app = apps.find((a) => a.id === appId);
    if (!app) return;
    setLaunching(true);
    await new Promise((r) => setTimeout(r, 300));
    const fresh: TodoItem = {
      id: `INS-${Date.now().toString().slice(-8)}`,
      title: `${app.name} · 新申请`,
      applicant: '当前用户',
      node: '导师审批',
      submittedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      status: 'pending',
    };
    setTodos([fresh, ...todos]);
    setActiveId(fresh.id);
    setLaunching(false);
    message.success(`已发起 ${app.name}，可在列表顶部查看`);
  };

  return (
    <Row gutter={16}>
      {/* 左侧：待办列表 */}
      <Col xs={24} lg={10}>
        <Card
          size="small"
          title="我的待办"
          extra={
            <Space size={8}>
              <Space.Compact style={{ width: 280 }}>
                <Select
                  size="small"
                  placeholder="选择应用发起申请"
                  style={{ flex: 1 }}
                  options={apps.map((a) => ({ value: a.id, label: a.name }))}
                  onChange={(id) => {
                    if (id) void handleLaunchInstance(id);
                  }}
                  loading={launching}
                />
                <Button
                  size="small"
                  title="用第一个应用快速发起"
                  onClick={() => {
                    const first = apps[0];
                    if (first) void handleLaunchInstance(first.id);
                  }}
                  loading={launching}
                >
                  发起
                </Button>
              </Space.Compact>
              <Button
                size="small"
                onClick={() => void refreshTodo()}
                loading={loading}
                title="从后端刷新"
              >
                刷新
              </Button>
            </Space>
          }
        >
          {todos.length === 0 ? (
            <Empty description="暂无待办" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <List
              size="small"
              dataSource={todos}
              renderItem={(item) => {
                const status = STATUS_TAG[item.status];
                return (
                  <List.Item
                    style={{
                      cursor: 'pointer',
                      background: item.id === activeId ? '#f0f7ff' : undefined,
                    }}
                    onClick={() => setActiveId(item.id)}
                  >
                    <List.Item.Meta
                      title={
                        <Space size={8}>
                          <Text strong>{item.title}</Text>
                          <Tag color={status.color}>{status.text}</Tag>
                          {item.countersign ? (
                            <Tag color="blue">
                              会签 {item.countersign.approved}/{item.countersign.total} 已同意
                            </Tag>
                          ) : null}
                        </Space>
                      }
                      description={`${item.applicant} · ${item.node} · ${item.submittedAt}`}
                    />
                  </List.Item>
                );
              }}
            />
          )}
        </Card>
      </Col>

      {/* 右侧：审批详情 */}
      <Col xs={24} lg={14}>
        {active ? (
          <ApprovalDetail todo={active} />
        ) : (
          <Card size="small">
            <Text type="secondary">左边选一条待办看详情</Text>
          </Card>
        )}
      </Col>
    </Row>
  );
}

function ApprovalDetail({ todo }: { todo: TodoItem }) {
  const [comment, setComment] = useState('');

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Card
        size="small"
        title={`${todo.title}（${todo.id}）`}
        extra={
          todo.countersign ? (
            <Tag color="blue">会签中</Tag>
          ) : todo.status === 'pending' ? (
            <Tag color="gold">待审批</Tag>
          ) : todo.status === 'approved' ? (
            <Tag color="green">已通过</Tag>
          ) : (
            <Tag color="red">已驳回</Tag>
          )
        }
      >
        <Descriptions
          size="small"
          column={2}
          items={[
            { key: 'applicant', label: '发起人', children: todo.applicant },
            { key: 'node', label: '当前节点', children: todo.node },
            { key: 'time', label: '提交时间', children: todo.submittedAt },
            {
              key: 'progress',
              label: '会签进度',
              children: todo.countersign
                ? `${todo.countersign.approved} / ${todo.countersign.total} 已同意`
                : '—',
            },
          ]}
        />
      </Card>

      <Card size="small" title="申请内容（只读）">
        <FormRenderer schema={DEVICE_BORROW_SCHEMA} readOnly />
      </Card>

      <Card size="small" title="审批流转">
        <Timeline
          items={[
            { color: 'green', children: `${todo.applicant} 提交申请 · ${todo.submittedAt}` },
            {
              color: todo.countersign ? 'blue' : 'gray',
              children: todo.countersign
                ? `会签节点 · 已同意 ${todo.countersign.approved} / ${todo.countersign.total}`
                : '导师审批 · 待处理',
            },
            { color: 'gray', children: '结束' },
          ]}
        />
      </Card>

      {todo.status === 'pending' && (
        <Card size="small" title="审批操作">
          <Input.TextArea
            rows={3}
            placeholder="审批意见（可空）"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <Space style={{ marginTop: 12 }}>
            <Button
              type="primary"
              onClick={() => {
                message.success('已同意');
              }}
            >
              同意
            </Button>
            <Button
              danger
              onClick={() => {
                message.warning('已驳回');
              }}
            >
              驳回
            </Button>
          </Space>
        </Card>
      )}
    </Space>
  );
}
