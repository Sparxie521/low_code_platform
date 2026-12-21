/**
 * 种子数据：部门、用户、以及一套可直接跑通的示例应用。
 * 用法：node prisma/seed.mjs   （在 apps/server 目录执行）
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

const raw =
  process.env.DATABASE_URL || 'mysql://root:123456@localhost:3306/lowcode_dev';
const url = new URL(raw);
const prisma = new PrismaClient({
  adapter: new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username) || 'root',
    password: decodeURIComponent(url.password) || '',
    database: url.pathname.replace(/^\//, '') || 'lowcode_dev',
    allowPublicKeyRetrieval: true,
  }),
});

const departments = [
  { name: '研发部', code: 'RD' },
  { name: '财务部', code: 'FIN' },
  { name: '行政部', code: 'ADM' },
];

const users = [
  {
    username: 'admin',
    realName: '系统管理员',
    role: 'admin',
    department: '行政部',
  },
  {
    username: 'u-1001',
    realName: '审批员甲',
    role: 'approver',
    department: '研发部',
  },
  {
    username: 'u-1002',
    realName: '审批员乙',
    role: 'approver',
    department: '研发部',
  },
  {
    username: 'u-2001',
    realName: '审批员丙',
    role: 'approver',
    department: '财务部',
  },
  {
    username: 'u-2002',
    realName: '设备负责人',
    role: 'approver',
    department: '财务部',
  },
  {
    username: 'u-3001',
    realName: '审批员丁',
    role: 'approver',
    department: '研发部',
  },
  {
    username: 'u-4001',
    realName: '同部门同事',
    role: 'user',
    department: '研发部',
  },
  {
    username: 'u-5001',
    realName: '外部门同事',
    role: 'user',
    department: '财务部',
  },
  {
    username: 'u-6001',
    realName: '代理人',
    role: 'approver',
    department: '研发部',
  },
];

async function main() {
  const deptIds = new Map();
  for (const dept of departments) {
    const row = await prisma.department.upsert({
      where: { name: dept.name },
      create: dept,
      update: { code: dept.code },
    });
    deptIds.set(dept.name, row.id);
  }

  for (const user of users) {
    await prisma.user.upsert({
      where: { username: user.username },
      create: {
        username: user.username,
        realName: user.realName,
        role: user.role,
        departmentId: deptIds.get(user.department) ?? null,
      },
      update: {
        realName: user.realName,
        role: user.role,
        departmentId: deptIds.get(user.department) ?? null,
        status: 'ACTIVE',
      },
    });
  }

  // 示例应用：请假申请
  let form = await prisma.formDefinition.findFirst({
    where: { name: '请假申请（示例）' },
  });
  if (!form) {
    form = await prisma.formDefinition.create({
      data: {
        name: '请假申请（示例）',
        dslJson: {
          fields: [
            {
              name: 'days',
              label: '请假天数',
              type: 'number',
              required: true,
              props: { min: 1, max: 30 },
            },
            {
              name: 'reason',
              label: '请假原因',
              type: 'textarea',
              required: true,
            },
          ],
        },
        createdBy: 'admin',
        status: 'published',
      },
    });
    await prisma.formVersion.create({
      data: {
        formId: form.id,
        version: form.version,
        dslJson: form.dslJson,
        checksum: 'seed-form-checksum',
        createdBy: 'admin',
      },
    });
  }

  let flow = await prisma.flowDefinition.findFirst({
    where: { name: '请假审批（示例）' },
  });
  if (!flow) {
    flow = await prisma.flowDefinition.create({
      data: {
        name: '请假审批（示例）',
        formRef: form.id,
        dslJson: {
          id: 'flow_leave_demo',
          name: '请假审批（示例）',
          version: 1,
          nodes: [
            { id: 'start', name: '开始', type: 'start' },
            {
              id: 't1',
              name: '主管审批',
              type: 'userTask',
              assignees: ['u-1001'],
              assignee: { value: 'u-1001', source: 'user' },
            },
            { id: 'end', name: '结束', type: 'end' },
          ],
          edges: [
            { from: 'start', to: 't1' },
            { from: 't1', to: 'end' },
          ],
        },
        createdBy: 'admin',
        status: 'published',
      },
    });
    await prisma.flowVersion.create({
      data: {
        flowId: flow.id,
        version: flow.version,
        dslJson: flow.dslJson,
        checksum: 'seed-flow-checksum',
        createdBy: 'admin',
      },
    });
  }

  const appKey = `flow:${flow.id}`;
  const existing = await prisma.appPointer.findUnique({ where: { appKey } });
  if (!existing) {
    const published = await prisma.publishedVersion.create({
      data: {
        appKey,
        version: 1,
        formId: form.id,
        flowId: flow.id,
        formVersion: form.version,
        flowVersion: flow.version,
        formSnapshot: form.dslJson,
        flowSnapshot: flow.dslJson,
        checksum: 'seed-published-checksum',
        publishedBy: 'admin',
      },
    });
    await prisma.appPointer.create({
      data: { appKey, publishedVersionId: published.id },
    });
  }

  console.log(
    '种子数据完成：部门 %d，用户 %d，示例表单 #%d，示例流程 #%d',
    departments.length,
    users.length,
    form.id,
    flow.id,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
