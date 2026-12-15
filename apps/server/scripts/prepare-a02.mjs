import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const run = `a02-test-${Date.now()}`;
const directory = resolve('a02-results', run);
const records = { run, base, created: [], requests: [] };
await mkdir(directory, { recursive: true });
async function save() {
  await writeFile(
    resolve(directory, 'manifest.json'),
    JSON.stringify(records, null, 2),
  );
}
async function call(method, path, actor, body) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-user-id': actor },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      `${method} ${path}: ${response.status} ${JSON.stringify(data)}`,
    );
  if (method === 'POST') {
    records.created.push({ path, data });
    await save();
  }
  return data;
}
function request(name, path, actor, body, expected) {
  records.requests.push({ name, method: 'POST', path, actor, body, expected });
}
try {
  // Read-only preflight: no data is created if the service or administrator is unavailable.
  const admin = await call('GET', '/api/auth/me', 'admin');
  const identity = admin.user || admin;
  if (identity.role !== 'admin') throw new Error('admin 身份不可用');
  const department = await call('POST', '/api/departments', 'admin', {
    name: run,
    code: run,
  });
  const users = {};
  for (const role of ['owner', 'receiver', 'agent']) {
    users[role] = `${run}-${role}`;
    await call('POST', '/api/users', 'admin', {
      username: users[role],
      realName: `A02 ${role}`,
      role: 'approver',
      departmentId: department.id,
    });
  }
  records.users = users;
  const form = await call('POST', '/api/forms', users.owner, {
    name: run,
    dslJson: {
      fields: [
        { name: 'reason', label: '测试原因', type: 'text', required: true },
      ],
    },
  });
  const flow = await call('POST', '/api/flows', users.owner, {
    name: run,
    formRef: form.id,
    dslJson: {
      id: run,
      name: run,
      version: 1,
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 't1',
          type: 'userTask',
          name: 'A02审批',
          assignees: [users.owner],
        },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { from: 'start', to: 't1' },
        { from: 't1', to: 'end' },
      ],
    },
  });
  await call('POST', '/api/publish', users.owner, {
    formId: form.id,
    flowId: flow.id,
  });
  records.flowId = flow.id;
  for (const scenario of ['H06', 'H07-H08', 'H11']) {
    const instance = await call('POST', '/api/instance', users.owner, {
      flowDefId: flow.id,
      formData: { reason: `${run}-${scenario}` },
      clientMutationId: `${run}-${scenario}`,
    });
    const detail = await call(
      'GET',
      `/api/instance/${instance.id}`,
      users.owner,
    );
    const task = detail.tasks.find((t) => t.status === 'PENDING');
    if (!task) throw new Error(`实例 ${instance.id} 未生成待办`);
    if (scenario === 'H06') {
      request(
        'H06-先成功审批',
        `/api/task/${task.id}/act`,
        users.owner,
        { action: 'APPROVED', clientMutationId: `${run}-approve-1` },
        '2xx',
      );
      request(
        'H06-再次审批，使用新键',
        `/api/task/${task.id}/act`,
        users.owner,
        { action: 'APPROVED', clientMutationId: `${run}-approve-2` },
        '409 TASK_ALREADY_COMPLETED',
      );
    } else if (scenario === 'H07-H08') {
      const transfer = await call(
        'POST',
        `/api/task/${task.id}/transfer`,
        users.owner,
        { targetUser: users.receiver, reason: run },
      );
      request(
        'H07-转交中审批',
        `/api/task/${task.id}/act`,
        users.owner,
        { action: 'APPROVED' },
        '409 TASK_STATE_CONFLICT',
      );
      request(
        'H08-先接受',
        `/api/transfers/${transfer.transferId}/accept`,
        users.receiver,
        {},
        '2xx',
      );
      request(
        'H08-重复接受',
        `/api/transfers/${transfer.transferId}/accept`,
        users.receiver,
        {},
        '409 TRANSFER_STATE_CONFLICT',
      );
    } else {
      const now = Date.now();
      const endAt = new Date(now + 120000).toISOString();
      await call('POST', '/api/delegations', users.owner, {
        agentId: users.agent,
        scope: `flow:${flow.id}`,
        startAt: new Date(now - 1000).toISOString(),
        endAt,
      });
      request(
        `H11-必须在 ${endAt} 后执行`,
        `/api/task/${task.id}/act`,
        users.agent,
        { action: 'APPROVED' },
        '403 PROXY_GRANT_EXPIRED',
      );
    }
  }
  const body = {
    flowDefId: flow.id,
    formData: { reason: `${run}-original` },
    clientMutationId: `${run}-H10`,
  };
  request('H10-首次请求', '/api/instance', users.owner, body, '2xx');
  request(
    'H10-相同请求重放',
    '/api/instance',
    users.owner,
    body,
    '2xx，实例ID与首次相同',
  );
  request(
    'H10-同键不同体',
    '/api/instance',
    users.owner,
    { ...body, formData: { reason: `${run}-changed` } },
    '409 IDEMPOTENCY_CONFLICT',
  );
  const collection = {
    info: {
      name: run,
      schema:
        'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: records.requests.map((r) => ({
      name: r.name,
      request: {
        method: r.method,
        header: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'x-user-id', value: r.actor },
        ],
        url: base + r.path,
        body: { mode: 'raw', raw: JSON.stringify(r.body, null, 2) },
        description: `预期：${r.expected}`,
      },
    })),
  };
  await writeFile(
    resolve(directory, 'postman.json'),
    JSON.stringify(collection, null, 2),
  );
  records.status = 'prepared-not-executed';
} catch (error) {
  records.status = 'blocked-or-partial';
  records.error = error.message;
  process.exitCode = 1;
} finally {
  await save();
  console.log(`结果：${directory}；${records.status}`);
}
