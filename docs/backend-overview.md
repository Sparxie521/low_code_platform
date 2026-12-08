# 后端架构与接口规范 (v0.2)

## 1. 技术栈

- Node.js + NestJS + TypeScript
- Prisma 7 + MySQL 8（`DATABASE_URL` 或 `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`）
- Ajv（DSL 结构校验 + 行列定位）
- Swagger UI：`http://localhost:3000/api-docs`

## 2. 领域对象

- **FormDefinition / FlowDefinition**：表单与流程定义，保存时写入 `FormVersion` / `FlowVersion` 历史。
- **PublishedVersion / AppPointer**：不可变发布快照与“当前版本”指针，发布在单事务内完成。
- **FlowInstance**：运行实例，启动时固化 `flowSnapshot` 与 `formSnapshot`，旧实例不受新发布影响。
- **Task**：审批任务，支持会签批次（`batch`）、转交（`originAssignee`）与状态 `PENDING_TRANSFER`。
- **EditLock**：单对象互斥锁（唯一键 `objectType + objectId`），默认租约 60 秒。
- **AuditLog**：强制解锁、转交、代理、发布等敏感操作留痕。
- **IdempotencyRecord**：`clientMutationId` 持久化幂等。
- **User / Department / Delegation / TransferRequest**：账号权限、部门、代理与转交。

## 3. DSL 结构

- 表单：`{ "fields": [{ "name": "days", "type": "number", "label": "天数", "required": true, "visibleWhen": "days > 3" }] }`
- 流程：`{ "nodes": [{ "id": "t1", "type": "userTask", "assignees": ["u-1001"] }], "edges": [{ "from": "start", "to": "t1" }] }`
- 表单等请求参数校验失败返回 400 `VALIDATION_FAILED`；流程 DSL 结构校验失败返回 422 `INVALID_DSL`，`details[]` 均带 `field / reason / line / column / suggestion`。

## 4. 接口目录

### 表单与流程

| 方法            | 路径                  | 说明                                                       |
| --------------- | --------------------- | ---------------------------------------------------------- |
| GET/POST        | `/api/forms`          | 列表 / 创建（创建写入 v1）                                 |
| GET/PUT/DELETE  | `/api/forms/:id`      | 详情 / 保存（校验 DSL、锁、`baseRevision`）/ 删除          |
| POST            | `/api/forms/draft`    | 保存草稿，**必须携带 `formId`**；内容未变化不涨 `revision` |
| POST/PUT/DELETE | `/api/forms/:id/lock` | 加锁 / 10 秒心跳续约 / 解锁（锁不存在返回 404）            |
| GET/POST        | `/api/flows`          | 流程列表 / 创建                                            |
| GET/PUT/DELETE  | `/api/flows/:id`      | 流程详情 / 保存 / 删除                                     |
| POST/PUT/DELETE | `/api/flows/:id/lock` | 流程编辑锁                                                 |

### 运行引擎

| 方法 | 路径                                             | 说明                                                  |
| ---- | ------------------------------------------------ | ----------------------------------------------------- |
| POST | `/api/instance`（兼容 `/api/instances`）         | 发起申请，支持 `clientMutationId`                     |
| GET  | `/api/instance/:id`（兼容 `/api/instances/:id`） | 实例详情 + 启动快照                                   |
| GET  | `/api/my-todo?assignee=`                         | 待办                                                  |
| POST | `/api/task/:id/act`                              | 审批（`APPROVED/REJECTED/ABSTAINED`），支持幂等与代理 |
| POST | `/api/task/:id/transfer`                         | 发起转交（待对方接受）                                |

### 发布、历史与导出

| 方法 | 路径                                              | 说明                                                                    |
| ---- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| POST | `/api/publish`                                    | 原子发布，返回版本号与 checksum                                         |
| GET  | `/api/publish/current?appKey=flow:1`              | 当前发布指针                                                            |
| GET  | `/api/publish/versions?appKey=`                   | 版本历史                                                                |
| GET  | `/api/publish/:id`                                | 指定发布版本                                                            |
| GET  | `/api/history/instances?scope=active/expired/all` | 半年内/到期实例                                                         |
| POST | `/api/history/archive`                            | 管理员归档到期实例（只标记不删除，运行中跳过）                          |
| POST | `/api/codegen/export`                             | 导出 React 工程 ZIP（`versionId/appKey/formId+flowId/formDsl+flowDsl`） |

### 账号、转交与代理

| 方法                | 路径                                            | 说明                                   |
| ------------------- | ----------------------------------------------- | -------------------------------------- |
| GET                 | `/api/auth/me`                                  | 当前身份（`x-user-id`，缺省 `u-1001`） |
| GET/POST/PUT/DELETE | `/api/users`、`/api/users/:id`                  | 用户管理（写操作需管理员，删除为停用） |
| GET/POST/PUT/DELETE | `/api/departments`、`/api/departments/:id`      | 部门管理（需管理员）                   |
| GET                 | `/api/transfers`                                | 我的转交待办                           |
| POST                | `/api/transfers/:id/accept` / `reject`          | 接受 / 拒绝（24 小时超时自动退回）     |
| GET/POST            | `/api/delegations`                              | 代理列表 / 创建（同部门或允许角色）    |
| POST                | `/api/delegations/:id/revoke`                   | 撤销代理                               |
| POST                | `/api/locks/:objectType/:objectId/force-unlock` | 管理员强制解锁并写审计                 |

> 草稿语义：`POST /api/forms/draft` 只更新 `FormDefinition` 的当前草稿与 `FormVersion` 历史，
> 不会改动 `PublishedVersion` / `AppPointer`；必须显式传 `formId`，内容未变化时返回 `changed:false` 且不增加 `revision`。
> `DELETE /api/forms/:id/lock`、`DELETE /api/flows/:id/lock`、`DELETE /api/locks/:type/:id` 在锁不存在时返回 404。

## 5. 错误契约

响应体固定为：

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "...",
    "details": [],
    "requestId": "req-...",
    "timestamp": "...",
    "path": "/api/..."
  }
}
```

15 个错误码见 `src/common/api-error.ts`。路径参数 id 会先经过 `IdPipe`，非法值返回 400，不会进入 Prisma。

## 6. 迁移与部署

- 本地旧库（曾用 `db push`）：执行 `scripts/apply-local-schema.sql`。
- 全新环境 / Docker：`prisma migrate deploy` 自动执行 `prisma/migrations`，随后 `node prisma/seed.mjs` 写入演示账号与示例应用。
- 一键启动：`docker compose up --build`（Web `http://localhost:8080`，API `http://localhost:3000`）。
- 备份：`scripts/backup-db.ps1`；恢复：`scripts/restore-db.ps1`。
