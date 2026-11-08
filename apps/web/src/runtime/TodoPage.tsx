import { useState } from 'react';
import {
  Button,
  Card,
  Col,
  Descriptions,
  Input,
  List,
  Row,
  Space,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';

import { DEVICE_BORROW_SCHEMA } from '../model/examples';
import { FormRenderer } from '../renderer/FormRenderer';

const { Text } = Typography;

interface TodoItem {
  id: string;
  title: string;
  applicant: string;
  node: string;
  /** 会签进度：已同意 / 总数；不是会签节点就是 undefined */
  countersign?: { approved: number; total: number };
  submittedAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

/** 第 4 周先用假数据，等 D 的 /my-todo 上线后换成接口 */
const MOCK_TODOS: TodoItem[] = [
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

/** 待办中心 + 审批详情（骨架版，样式第 6 周再美化） */
export function TodoPage() {
  const [activeId, setActiveId] = useState<string | null>('INS-2026-002');
  const active = MOCK_TODOS.find((item) => item.id === activeId) ?? null;

  return (
    <Row gutter={16}>
      <Col xs={24} lg={10}>
        <Card size="small" title="我的待办">
          <List
            dataSource={MOCK_TODOS}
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
        </Card>
      </Col>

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
        extra={todo.countersign ? <Tag color="blue">会签中</Tag> : <Tag color="gold">待审批</Tag>}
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
              message.success('已同意（第 4 周骨架，未落库）');
            }}
          >
            同意
          </Button>
          <Button
            danger
            onClick={() => {
              message.warning('已驳回（第 4 周骨架，未落库）');
            }}
          >
            驳回
          </Button>
          <Text type="secondary">第 4 周只做骨架，按钮暂不落库</Text>
        </Space>
      </Card>
    </Space>
  );
}
