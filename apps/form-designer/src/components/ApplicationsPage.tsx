import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Modal,
  Select,
  Space,
  Table,
  message,
} from 'antd';
import { PreviewPanel } from './PreviewPanel';
import { createClientMutationId } from '../utils/clientMutationId';
import { fetchUsers, getUsername, setUsername, type UserInfo } from '../utils/collab';
import type { MaterialNode } from '../types/designer';

const API = import.meta.env.VITE_API_BASE_URL ?? '/platform-api';
interface Publication {
  id: number;
  appKey: string;
  version: number;
  flowId: number;
  name: string;
  formSnapshot: { fields: MaterialNode[] };
}
interface Task {
  id: number;
  instanceId: number;
  nodeId: string;
  assignee: string;
}
interface InstanceDetail {
  instance: {
    id: number;
    status: string;
    flowDefId: number;
    formSnapshot: Record<string, unknown>;
  };
  tasks: Array<Task & { status: string }>;
}
const statusLabel = (status: string) =>
  ({
    RUNNING: '审批中',
    COMPLETED: '已完成',
    REJECTED: '已驳回',
    PENDING: '待处理',
    APPROVED: '已同意',
    ABSTAINED: '已弃权',
    CANCELLED: '已结束',
  })[status] ?? status;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}/api/${path}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message ?? `请求失败（${response.status}）`);
  return body as T;
}

export function ApplicationsPage() {
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [user, setUser] = useState(getUsername() ?? 'u-1001');
  const [apps, setApps] = useState<Publication[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selected, setSelected] = useState<Publication>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastInstance, setLastInstance] = useState<number>();
  const [detail, setDetail] = useState<InstanceDetail>();

  const refresh = useCallback(async () => {
    try {
      const [flows, todo] = await Promise.all([
        request<Array<{ id: number; name: string; status: string }>>('flows'),
        request<Task[]>(`my-todo?assignee=${encodeURIComponent(user)}`),
      ]);
      const versions = await Promise.all(
        flows
          .filter((flow) => flow.status === 'published')
          .map(async (flow) => {
            const current = await request<Publication>(
              `publish/current?appKey=${encodeURIComponent(`flow:${flow.id}`)}`,
            );
            return { ...current, name: flow.name };
          }),
      );
      setApps(versions);
      setTasks(todo);
      setError('');
    } catch (cause) {
      setError(String(cause));
    }
  }, [user]);

  useEffect(() => {
    void fetchUsers()
      .then(setUsers)
      .catch((cause) => setError(String(cause)));
    void refresh();
  }, [refresh]);

  const mutate = async (path: string, body: Record<string, unknown>) =>
    request<{ id: number }>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': user },
      body: JSON.stringify({ ...body, clientMutationId: createClientMutationId() }),
    });

  const submit = async (values: Record<string, unknown>) => {
    if (!selected) return;
    setBusy(true);
    try {
      const instance = await mutate('instances', {
        flowDefId: selected.flowId,
        appKey: selected.appKey,
        formData: values,
      });
      setLastInstance(instance.id);
      setSelected(undefined);
      message.success(`申请已发起，实例 #${instance.id}`);
      await refresh();
    } catch (cause) {
      message.error(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const act = async (task: Task, action: string) => {
    setBusy(true);
    try {
      await mutate(`tasks/${task.id}/act`, { action });
      message.success('审批已提交');
      await refresh();
    } catch (cause) {
      message.error(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const showInstance = async (id: number) => {
    try {
      setDetail(await request<InstanceDetail>(`instances/${id}`));
    } catch (cause) {
      message.error(String(cause));
    }
  };

  const exportApp = async (app: Publication) => {
    try {
      const response = await fetch(`${API}/api/codegen/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': user },
        body: JSON.stringify({ versionId: app.id }),
      });
      if (!response.ok) throw new Error((await response.json()).error?.message ?? '导出失败');
      const bytes = await response.arrayBuffer();
      const archive = new DataView(bytes);
      const footer = archive.byteLength - 22;
      // JSZip 生成的归档没有 ZIP 注释，结尾应为完整的中央目录结束记录。
      if (
        footer < 4 ||
        archive.getUint32(0, true) !== 0x04034b50 ||
        archive.getUint32(footer, true) !== 0x06054b50 ||
        archive.getUint16(footer + 20, true) !== 0
      ) {
        throw new Error('下载的 ZIP 文件不完整');
      }
      const version = response.headers.get('x-export-version-id');
      if (version && version !== String(app.id)) throw new Error('下载的应用版本与所选版本不一致');

      const expectedHash = response.headers.get('x-export-zip-sha256');
      if (expectedHash && globalThis.crypto?.subtle) {
        const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        const actualHash = Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        if (actualHash !== expectedHash) throw new Error('下载的 ZIP 文件校验失败');
      }

      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `应用-${app.flowId}-V${app.version}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) {
      message.error(`导出失败：${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%', padding: 20 }}>
      <Space>
        <span>当前身份</span>
        <Select
          aria-label="应用运行身份"
          value={user}
          style={{ minWidth: 180 }}
          options={users.map((item) => ({
            value: item.username,
            label: `${item.realName} (${item.username})`,
          }))}
          onChange={(value) => {
            setUser(value);
            setUsername(value);
          }}
        />
        <Button onClick={() => void refresh()}>刷新应用与待办</Button>
        {lastInstance && (
          <Button onClick={() => void showInstance(lastInstance)}>
            查看刚发起的实例 #{lastInstance}
          </Button>
        )}
      </Space>
      {error && <Alert type="error" title={error} showIcon />}
      <Card title="已发布应用">
        {apps.length ? (
          <Space orientation="vertical" style={{ width: '100%' }}>
            {apps.map((app) => (
              <Space key={app.id}>
                <strong>{app.name}</strong>
                <span>V{app.version}</span>
                <Button onClick={() => setSelected(app)}>填报 {app.name}</Button>
                <Button onClick={() => void exportApp(app)}>导出 React 工程</Button>
              </Space>
            ))}
          </Space>
        ) : (
          <Empty description="还没有已发布应用，请先在流程设计器发布" />
        )}
      </Card>
      <Card title="我的待办">
        <Table<Task>
          rowKey="id"
          dataSource={tasks}
          pagination={{ pageSize: 8 }}
          columns={[
            { title: '任务', dataIndex: 'id' },
            { title: '实例', dataIndex: 'instanceId' },
            { title: '节点', dataIndex: 'nodeId' },
            {
              title: '操作',
              render: (_, task) => (
                <Space>
                  <Button onClick={() => void showInstance(task.instanceId)}>详情</Button>
                  <Button disabled={busy} onClick={() => void act(task, 'APPROVED')}>
                    同意
                  </Button>
                  <Button disabled={busy} onClick={() => void act(task, 'REJECTED')}>
                    驳回
                  </Button>
                  <Button disabled={busy} onClick={() => void act(task, 'ABSTAINED')}>
                    弃权
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      {selected && (
        <PreviewPanel
          key={selected.id}
          visible
          fields={selected.formSnapshot.fields}
          onClose={() => setSelected(undefined)}
          onSubmit={submit}
          submitting={busy}
        />
      )}
      <Modal
        title="实例详情"
        open={!!detail}
        footer={null}
        onCancel={() => setDetail(undefined)}
        width={760}
      >
        {detail && (
          <Space orientation="vertical" style={{ width: '100%' }}>
            <Descriptions
              items={[
                { key: 'id', label: '申请编号', children: detail.instance.id },
                { key: 'status', label: '状态', children: statusLabel(detail.instance.status) },
              ]}
            />
            <Table
              rowKey="name"
              pagination={false}
              size="small"
              dataSource={Object.entries(detail.instance.formSnapshot).map(([name, value]) => ({
                name,
                label:
                  apps
                    .find((app) => app.flowId === detail.instance.flowDefId)
                    ?.formSnapshot.fields.find((field) => field.name === name)?.label ?? name,
                value: typeof value === 'object' ? JSON.stringify(value) : String(value ?? ''),
              }))}
              columns={[
                { title: '字段', dataIndex: 'label' },
                { title: '填写内容', dataIndex: 'value' },
              ]}
            />
            <Table<Task & { status: string }>
              rowKey="id"
              dataSource={detail.tasks}
              pagination={false}
              size="small"
              columns={[
                { title: '任务', dataIndex: 'id' },
                { title: '处理人', dataIndex: 'assignee' },
                { title: '状态', dataIndex: 'status', render: statusLabel },
              ]}
            />
          </Space>
        )}
      </Modal>
    </Space>
  );
}
