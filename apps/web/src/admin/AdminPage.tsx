import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import type { TableProps } from 'antd';
import { CatalogPanel } from './CatalogPanel';

import { ApiClientError } from '../api/errors';
import {
  createPlatformDelegation,
  createPlatformDepartment,
  createPlatformUser,
  deletePlatformDepartment,
  listPlatformDelegations,
  listPlatformDepartments,
  listPlatformRoles,
  listPlatformUsers,
  removePlatformUser,
  revokePlatformDelegation,
  updatePlatformDepartment,
  updatePlatformUser,
  type PlatformDelegation,
  type PlatformDepartment,
  type PlatformRoleOption,
  type PlatformUser,
  type PlatformUserInput,
} from '../api/platform';

const { Text } = Typography;

const ROLE_COLOR: Record<string, string> = {
  user: 'default',
  approver: 'blue',
  admin: 'purple',
};

const ROLE_FALLBACK: Record<string, string> = {
  user: '普通用户',
  approver: '审批人',
  admin: '系统管理员',
};

const DELEGATION_STATUS: Record<string, { color: string; text: string }> = {
  ACTIVE: { color: 'green', text: '生效中' },
  REVOKED: { color: 'default', text: '已撤销' },
  EXPIRED: { color: 'orange', text: '已过期' },
};

function errorText(error: unknown): string {
  return error instanceof ApiClientError ? error.toDisplay() : String(error);
}

function formatTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', { hour12: false });
}

/** datetime-local 输入值（本地时间，精确到分钟） */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/**
 * R18：系统管理（用户 / 部门 / 角色 / 代理授权）。
 *
 * 管理类接口要求管理员身份（后端 requireAdmin），因此本页单独选择管理员身份（默认 admin），
 * 不跟随「申请与审批 / 待办事项」里的普通业务身份。新增/编辑/删除/停用、部门维护、
 * 代理授权的授予与撤销都从这里完成（对应 FT-12、FT-19）。
 */
export function AdminPage() {
  const [adminUser, setAdminUser] = useState<string>(() => {
    try {
      return localStorage.getItem('workspace_admin_user') || 'admin';
    } catch {
      return 'admin';
    }
  });
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [userPage, setUserPage] = useState(1);
  const [departments, setDepartments] = useState<PlatformDepartment[]>([]);
  const [roles, setRoles] = useState<PlatformRoleOption[]>([]);
  const [delegations, setDelegations] = useState<PlatformDelegation[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<string | null>(null);

  const [userModal, setUserModal] = useState<{ open: boolean; editing?: PlatformUser }>({
    open: false,
  });
  const [userForm] = Form.useForm<PlatformUserInput>();
  const [deptModal, setDeptModal] = useState<{ open: boolean; editing?: PlatformDepartment }>({
    open: false,
  });
  const [deptForm] = Form.useForm<{ name: string; code?: string }>();

  const [delPrincipal, setDelPrincipal] = useState('u-1001');
  const [delAgent, setDelAgent] = useState('u-6001');
  const [delStart, setDelStart] = useState(() => toLocalInput(new Date()));
  const [delEnd, setDelEnd] = useState(() =>
    toLocalInput(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)),
  );

  const refresh = useCallback(async (createdId?: PlatformUser['id']) => {
    setLoading(true);
    try {
      const [userList, departmentList, roleList, delegationList] = await Promise.all([
        listPlatformUsers(),
        listPlatformDepartments(),
        listPlatformRoles(),
        listPlatformDelegations(),
      ]);
      // 新账号可能排在后续分页，创建后先在首页展示，方便核对。
      const created = userList.find((user) => user.id === createdId);
      if (created) setUserPage(1);
      setUsers(created ? [created, ...userList.filter((user) => user.id !== createdId)] : userList);
      setDepartments(departmentList);
      setRoles(roleList);
      setDelegations(delegationList);
      setOffline(null);
    } catch (error) {
      setOffline(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const changeAdminUser = (value: string) => {
    try {
      localStorage.setItem('workspace_admin_user', value);
    } catch {
      // 忽略本地存储失败
    }
    setAdminUser(value);
  };

  const roleLabel = (value: string) =>
    roles.find((item) => item.value === value)?.label ?? ROLE_FALLBACK[value] ?? value;

  const userLabel = (username: string) => {
    const user = users.find((item) => item.username === username);
    return user?.realName ? `${user.realName}（${username}）` : username;
  };

  const adminOptions = users
    .filter((user) => user.role === 'admin')
    .map((user) => ({
      value: user.username,
      label: user.realName ? `${user.realName}（${user.username}）` : user.username,
    }));
  if (adminOptions.length === 0) adminOptions.push({ value: 'admin', label: 'admin' });

  const userOptions = users.map((user) => ({
    value: user.username,
    label: `${user.realName ?? user.username}（${user.username}·${roleLabel(user.role)}）`,
  }));

  // ---------------- 用户管理 ----------------
  const openCreateUser = () => {
    setUserModal({ open: true });
  };

  const openEditUser = (user: PlatformUser) => {
    setUserModal({ open: true, editing: user });
  };

  const submitUser = async () => {
    try {
      const values = await userForm.validateFields();
      setBusy(true);
      const payload: PlatformUserInput = {
        ...values,
        realName: values.realName?.trim() ?? '',
        departmentId: values.departmentId ?? null,
      };
      let createdId: PlatformUser['id'] | undefined;
      if (userModal.editing) {
        await updatePlatformUser(adminUser, userModal.editing.id, payload);
        message.success('用户已更新');
      } else {
        createdId = (await createPlatformUser(adminUser, payload)).id;
        message.success('用户已创建');
      }
      setUserModal({ open: false });
      await refresh(createdId);
    } catch (error) {
      if ((error as { errorFields?: unknown }).errorFields) return; // 表单校验提示由 antd 展示
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const toggleUserStatus = async (user: PlatformUser) => {
    setBusy(true);
    try {
      await updatePlatformUser(adminUser, user.id, {
        status: user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE',
      });
      message.success(user.status === 'ACTIVE' ? '用户已停用' : '用户已启用');
      await refresh();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const deleteUser = async (user: PlatformUser) => {
    setBusy(true);
    try {
      const result = await removePlatformUser(adminUser, user.id);
      message.success(result.message ?? (result.deleted ? '用户已删除' : '已停用'));
      await refresh();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const userColumns: TableProps<PlatformUser>['columns'] = [
    { title: '用户名', dataIndex: 'username', key: 'username' },
    {
      title: '姓名',
      dataIndex: 'realName',
      key: 'realName',
      render: (value: string | null | undefined) => value || '—',
    },
    {
      title: '角色',
      dataIndex: 'role',
      key: 'role',
      render: (value: string) => (
        <Tag color={ROLE_COLOR[value] ?? 'default'}>{roleLabel(value)}</Tag>
      ),
    },
    {
      title: '部门',
      dataIndex: 'departmentName',
      key: 'departmentName',
      render: (value: string | null | undefined) => value || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (value: string) => (
        <Tag color={value === 'ACTIVE' ? 'green' : 'default'}>
          {value === 'ACTIVE' ? '启用' : '停用'}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      render: (_: unknown, user: PlatformUser) => (
        <Space size={4} wrap>
          <Button size="small" onClick={() => openEditUser(user)}>
            编辑
          </Button>
          <Button size="small" loading={busy} onClick={() => void toggleUserStatus(user)}>
            {user.status === 'ACTIVE' ? '停用' : '启用'}
          </Button>
          <Button size="small" danger loading={busy} onClick={() => void deleteUser(user)}>
            删除
          </Button>
        </Space>
      ),
    },
  ];

  // ---------------- 部门管理 ----------------
  const openDeptModal = (editing?: PlatformDepartment) => {
    setDeptModal({ open: true, editing });
  };

  const submitDepartment = async () => {
    try {
      const values = await deptForm.validateFields();
      setBusy(true);
      if (deptModal.editing) {
        await updatePlatformDepartment(adminUser, deptModal.editing.id, {
          name: values.name.trim(),
          code: values.code?.trim() ?? '',
        });
        message.success('部门已更新');
      } else {
        await createPlatformDepartment(adminUser, {
          name: values.name.trim(),
          code: values.code?.trim() || undefined,
        });
        message.success('部门已创建');
      }
      setDeptModal({ open: false });
      await refresh();
    } catch (error) {
      if ((error as { errorFields?: unknown }).errorFields) return;
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const deleteDepartment = async (department: PlatformDepartment) => {
    setBusy(true);
    try {
      await deletePlatformDepartment(adminUser, department.id);
      message.success('部门已删除');
      await refresh();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const departmentColumns: TableProps<PlatformDepartment>['columns'] = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 70 },
    { title: '部门名称', dataIndex: 'name', key: 'name' },
    {
      title: '编码',
      dataIndex: 'code',
      key: 'code',
      render: (value: string | null | undefined) => value || '—',
    },
    {
      title: '操作',
      key: 'actions',
      render: (_: unknown, department: PlatformDepartment) => (
        <Space size={4}>
          <Button size="small" onClick={() => openDeptModal(department)}>
            编辑
          </Button>
          <Button
            size="small"
            danger
            loading={busy}
            onClick={() => void deleteDepartment(department)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ];

  // ---------------- 代理授权 ----------------
  const submitDelegation = async () => {
    if (delPrincipal === delAgent) {
      message.warning('委托人不能与代理人相同');
      return;
    }
    const start = new Date(delStart);
    const end = new Date(delEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      message.warning('请填写合法的开始/结束时间');
      return;
    }
    if (end <= start) {
      message.warning('结束时间必须晚于开始时间');
      return;
    }
    setBusy(true);
    try {
      await createPlatformDelegation(adminUser, {
        principalId: delPrincipal,
        agentId: delAgent,
        scope: 'ALL',
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      });
      message.success('代理授权已创建');
      await refresh();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const revokeDelegation = async (delegation: PlatformDelegation) => {
    setBusy(true);
    try {
      await revokePlatformDelegation(adminUser, delegation.id);
      message.success('代理授权已撤销');
      await refresh();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const delegationColumns: TableProps<PlatformDelegation>['columns'] = [
    {
      title: '委托人（审批人）',
      dataIndex: 'principalId',
      key: 'principalId',
      render: (value: string) => userLabel(value),
    },
    {
      title: '代理人',
      dataIndex: 'agentId',
      key: 'agentId',
      render: (value: string) => userLabel(value),
    },
    {
      title: '范围',
      dataIndex: 'scope',
      key: 'scope',
      render: (value: string) => (value === 'ALL' ? '全部审批' : value),
    },
    {
      title: '开始时间',
      dataIndex: 'startAt',
      key: 'startAt',
      render: (value: string) => formatTime(value),
    },
    {
      title: '结束时间',
      dataIndex: 'endAt',
      key: 'endAt',
      render: (value: string) => formatTime(value),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (value: string) => (
        <Tag color={DELEGATION_STATUS[value]?.color ?? 'default'}>
          {DELEGATION_STATUS[value]?.text ?? value}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      render: (_: unknown, delegation: PlatformDelegation) =>
        delegation.status === 'ACTIVE' ? (
          <Button
            size="small"
            danger
            loading={busy}
            onClick={() => void revokeDelegation(delegation)}
          >
            撤销
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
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
        title="系统管理"
        extra={
          <Space size={8} wrap>
            <Text type="secondary">管理员身份</Text>
            <Select
              size="small"
              style={{ width: 210 }}
              value={adminUser}
              options={adminOptions}
              onChange={changeAdminUser}
              aria-label="管理员身份"
            />
            <Button size="small" loading={loading} onClick={() => void refresh()}>
              刷新
            </Button>
          </Space>
        }
      >
        <Tabs
          defaultActiveKey="users"
          items={[
            {
              key: 'users',
              label: `用户管理（${users.length}）`,
              children: (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Space wrap>
                    <Button type="primary" onClick={openCreateUser}>
                      新增用户
                    </Button>
                    <Text type="secondary">
                      删除：无引用用户为物理删除；有历史任务/审批记录的用户会被拒绝删除（请改用「停用」保留追溯）。
                    </Text>
                  </Space>
                  <Table<PlatformUser>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={users}
                    columns={userColumns}
                    pagination={{
                      current: userPage,
                      onChange: setUserPage,
                      pageSize: 10,
                      hideOnSinglePage: true,
                    }}
                  />
                </Space>
              ),
            },
            {
              key: 'departments',
              label: `部门管理（${departments.length}）`,
              children: (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Button type="primary" onClick={() => openDeptModal()}>
                    新增部门
                  </Button>
                  <Table<PlatformDepartment>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={departments}
                    columns={departmentColumns}
                    pagination={false}
                  />
                </Space>
              ),
            },
            {
              key: 'roles',
              label: '角色管理',
              children: (
                <CatalogPanel kind="roles" actor={adminUser} users={users} onChange={refresh} />
              ),
            },
            {
              key: 'assignee-sources',
              label: '审批人来源',
              children: (
                <CatalogPanel
                  kind="assignee-sources"
                  actor={adminUser}
                  users={users}
                  onChange={refresh}
                />
              ),
            },
            {
              key: 'delegations',
              label: `代理授权（${delegations.length}）`,
              children: (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Card size="small" title="新增代理授权">
                    <Space wrap size={8}>
                      <Select
                        style={{ width: 230 }}
                        value={delPrincipal}
                        options={userOptions}
                        onChange={setDelPrincipal}
                        aria-label="委托人"
                      />
                      <Text type="secondary">委托给</Text>
                      <Select
                        style={{ width: 230 }}
                        value={delAgent}
                        options={userOptions}
                        onChange={setDelAgent}
                        aria-label="代理人"
                      />
                      <Input
                        type="datetime-local"
                        value={delStart}
                        onChange={(event) => setDelStart(event.target.value)}
                        aria-label="开始时间"
                        style={{ width: 210 }}
                      />
                      <Text type="secondary">至</Text>
                      <Input
                        type="datetime-local"
                        value={delEnd}
                        onChange={(event) => setDelEnd(event.target.value)}
                        aria-label="结束时间"
                        style={{ width: 210 }}
                      />
                      <Button type="primary" loading={busy} onClick={() => void submitDelegation()}>
                        新增代理授权
                      </Button>
                    </Space>
                    <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                      代理范围：全部审批。委托人必须是审批人（approver）；代理人可代为处理委托人待办
                      （代理待办会带「代理待办」标记）。到期自动失效，也可在这里撤销。
                    </Text>
                  </Card>
                  <Table<PlatformDelegation>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={delegations}
                    columns={delegationColumns}
                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                  />
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={userModal.open}
        title={userModal.editing ? `编辑用户 · ${userModal.editing.username}` : '新增用户'}
        okText="保存"
        cancelText="取消"
        confirmLoading={busy}
        onOk={() => void submitUser()}
        onCancel={() => setUserModal({ open: false })}
        destroyOnClose
      >
        <Form
          key={userModal.editing ? `edit-${userModal.editing.id}` : 'create'}
          form={userForm}
          layout="vertical"
          preserve={false}
          initialValues={
            userModal.editing
              ? {
                  username: userModal.editing.username,
                  realName: userModal.editing.realName ?? '',
                  role: userModal.editing.role,
                  status: userModal.editing.status,
                  departmentId: userModal.editing.departmentId ?? undefined,
                }
              : { role: 'user', status: 'ACTIVE' }
          }
        >
          <Form.Item
            name="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
          >
            <Input placeholder="例如 u-7001" />
          </Form.Item>
          <Form.Item name="realName" label="姓名">
            <Input placeholder="真实姓名" />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true, message: '请选择角色' }]}>
            <Select
              options={
                roles.length > 0
                  ? roles
                  : Object.entries(ROLE_FALLBACK).map(([value, label]) => ({ value, label }))
              }
            />
          </Form.Item>
          <Form.Item name="departmentId" label="部门">
            <Select
              allowClear
              placeholder="不选表示无所属部门"
              options={departments.map((item) => ({ value: item.id, label: item.name }))}
            />
          </Form.Item>
          <Form.Item name="status" label="状态">
            <Select
              options={[
                { value: 'ACTIVE', label: '启用' },
                { value: 'DISABLED', label: '停用' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={deptModal.open}
        title={deptModal.editing ? `编辑部门 · ${deptModal.editing.name}` : '新增部门'}
        okText="保存"
        cancelText="取消"
        confirmLoading={busy}
        onOk={() => void submitDepartment()}
        onCancel={() => setDeptModal({ open: false })}
        destroyOnClose
      >
        <Form
          key={deptModal.editing ? `dept-${deptModal.editing.id}` : 'dept-new'}
          form={deptForm}
          layout="vertical"
          preserve={false}
          initialValues={{
            name: deptModal.editing?.name ?? '',
            code: deptModal.editing?.code ?? '',
          }}
        >
          <Form.Item
            name="name"
            label="部门名称"
            rules={[{ required: true, message: '请输入部门名称' }]}
          >
            <Input placeholder="例如 研发部" />
          </Form.Item>
          <Form.Item name="code" label="部门编码">
            <Input placeholder="可选，例如 RD" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
