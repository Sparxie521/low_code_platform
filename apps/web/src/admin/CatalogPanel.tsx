import { useEffect, useState } from 'react';
import { App, Button, Form, Input, Modal, Select, Space, Table } from 'antd';
import { ApiClientError, requestJSON } from '../api/errors';
import type { PlatformUser } from '../api/platform';

interface CatalogRow {
  id: number;
  code?: string;
  name?: string;
  value?: string;
  label?: string;
  builtin?: boolean;
  user?: { username: string };
}

interface CatalogFields {
  code: string;
  name: string;
  username?: string;
}

export function CatalogPanel({
  kind,
  actor,
  users,
  onChange,
}: {
  kind: 'roles' | 'assignee-sources';
  actor: string;
  users: PlatformUser[];
  onChange: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const api = (import.meta.env.VITE_API_BASE_URL ?? '/platform-api') + '/api/' + kind;
  const title = kind === 'roles' ? '角色' : '审批人来源';
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [editing, setEditing] = useState<CatalogRow | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm<CatalogFields>();

  useEffect(() => {
    const controller = new AbortController();
    void requestJSON<CatalogRow[]>(api, { signal: controller.signal })
      .then(setRows)
      .catch((error) => {
        if (!controller.signal.aborted)
          message.error(error instanceof Error ? error.message : '加载失败');
      });
    return () => controller.abort();
  }, [api, message]);

  const showEditor = (row: CatalogRow | null) => {
    setEditing(row);
    form.setFieldsValue({
      code: row?.code ?? row?.value ?? '',
      name: row?.name ?? row?.label ?? '',
      username: row?.user?.username,
    });
    setOpen(true);
  };

  const mutate = async (method: 'POST' | 'PUT' | 'DELETE', id?: number, body?: CatalogFields) => {
    setBusy(true);
    try {
      await requestJSON(id ? `${api}/${id}` : api, {
        method,
        headers: { 'x-user-id': actor },
        body,
      });
      setRows(await requestJSON<CatalogRow[]>(api));
      setOpen(false);
      await onChange();
    } catch (error) {
      message.error(error instanceof ApiClientError ? error.toDisplay() : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Button type="primary" onClick={() => showEditor(null)}>
        新增{title}
      </Button>
      <Table<CatalogRow>
        rowKey="id"
        size="small"
        dataSource={rows}
        columns={[
          { title: '标识', key: 'code', render: (_, row) => row.code ?? row.value },
          { title: '名称', key: 'name', render: (_, row) => row.name ?? row.label },
          ...(kind === 'assignee-sources'
            ? [
                {
                  title: '审批人',
                  key: 'user',
                  render: (_: unknown, row: CatalogRow) => row.user?.username,
                },
              ]
            : []),
          {
            title: '操作',
            key: 'actions',
            render: (_, row) => (
              <Space>
                <Button size="small" onClick={() => showEditor(row)}>
                  编辑
                </Button>
                <Button
                  size="small"
                  danger
                  disabled={row.builtin || busy}
                  onClick={() => void mutate('DELETE', row.id)}
                >
                  删除
                </Button>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        title={`${editing ? '编辑' : '新增'}${title}`}
        open={open}
        okText="保存"
        cancelText="取消"
        confirmLoading={busy}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        forceRender
      >
        <Form
          name={`catalog-${kind}`}
          form={form}
          layout="vertical"
          onFinish={(values) => void mutate(editing ? 'PUT' : 'POST', editing?.id, values)}
        >
          <Form.Item name="code" label="标识" rules={[{ required: true }]}>
            <Input disabled={editing !== null} />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          {kind === 'assignee-sources' && (
            <Form.Item name="username" label="审批人" rules={[{ required: true }]}>
              <Select
                options={users
                  .filter((user) => user.status === 'ACTIVE')
                  .map((user) => ({
                    label: user.realName ? `${user.realName}（${user.username}）` : user.username,
                    value: user.username,
                  }))}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </Space>
  );
}
