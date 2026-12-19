# 运行页接入 MySQL 后端（Prisma）——接入说明与持久化验收记录

日期：2026-12-19　分支：`feat/runtime-mysql`（基于 `dev e4cce70` + 合并 `codex/mysql-my-done` 35d0c37）

## 一、接了什么

运行页（5173 →「运行页」页签）默认数据源切到 **MySQL 后端**：前端调 `/platform-api/...` → Vite 代理改写为 `http://127.0.0.1:3001/...` → `apps/server`（NestJS + Prisma）→ MySQL。
旧 JSON 文件演示后端保留在同一个页签的「演示后端」切换项里（`/api` → 3000），供旧 E2E 与演示使用。

| 能力 | 前端调用（经 Web 代理）                                                                                                                   | 后端实现                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 身份 | `GET /platform-api/api/users`                                                                                                             | accounts 模块（种子用户 admin、u-1001…u-6001）                                                     |
| 发起 | `GET /platform-api/api/flows` + `GET /platform-api/api/forms/:id` + `POST /platform-api/api/instances`（`x-user-id`、`clientMutationId`） | engine.startProcess（发布快照优先）                                                                |
| 待办 | `GET /platform-api/api/my-todo?assignee=`                                                                                                 | engine.getMyTodo（Task 行）                                                                        |
| 已办 | `GET /platform-api/api/my-done?assignee=`                                                                                                 | engine.getMyDone（codex/mysql-my-done 35d0c37；本人审批按 assignee，代理审批按审计日志实际操作人） |
| 详情 | `GET /platform-api/api/instances/:id`                                                                                                     | engine.getInstanceDetail（instance/tasks/flowSnapshot/publishedVersion）                           |
| 审批 | `POST /platform-api/api/tasks/:id/act`（`APPROVED` / `REJECTED` / `ABSTAINED`）                                                           | engine.approveTask（幂等 + 会签聚合）                                                              |
| 转交 | `POST /platform-api/api/tasks/:id/transfer` + `GET /platform-api/api/transfers` + `POST /platform-api/api/transfers/:id/accept\|reject`   | transfers 模块（待接受 → 接受/拒绝，24h 过期）                                                     |

实现文件：

- `apps/web/src/api/platform.ts`：MySQL 后端客户端（统一 `requestJSON` + A02 错误展示）
- `apps/web/src/runtime/MySQLRuntimePage.tsx`：MySQL 版运行页（当前身份、待办、已办、发起申请、实例详情抽屉、同意/驳回/弃权、转交与转交请求收件箱）
- `apps/web/src/runtime/DemoRuntimePage.tsx` + `RuntimePage.tsx`：保留原演示后端并加「运行数据源」切换（默认 MySQL 后端）
- `apps/web/e2e/integration.spec.ts`：新增「运行页（MySQL）：发起 → 审批 → 查看已办」用例（`INTEGRATION_E2E=1` 时随整合 job 运行）

## 二、联调时发现的后端差异（需后端对齐）

> 2026-12-19 更新：`codex/mysql-my-done` f676352 已补齐下列第 3、4 项与字段权限（详见文末「五、字段权限与审批意见接入」）。仍待对齐：第 1 项（my-todo 标题/节点名）、第 2 项（act 响应结构统一）、第 5 项（代理审批进入代理人待办）；第 6 项已由前端兼容。

1. `GET /api/my-todo` 返回的是 Task 原表行（`id/instanceId/nodeId/assignee/batch/status/createdAt`），没有标题、节点名、表单摘要。前端目前对每条待办再请求一次 `GET /api/instances/:id` 拼出标题与节点名（N+1 请求，演示规模可以）。建议 my-todo 直接带 `title`、`nodeName`（或 `instanceStub`）。
2. `POST /api/tasks/:id/act` 的响应结构不固定：整单结束时返回 FlowInstance，会签等待/驳回/迟到时返回 `{ message }`。前端已改为忽略响应体、统一重新 `GET /api/instances/:id`。建议固定返回同一结构。
3. **审批意见（comment）目前不落库**：`task` 表没有 comment 字段，`approveTask` 也不接收 comment 入参。运行页的文本框目前只作为「转交原因」使用；如果需要审批意见可追溯，请在 Task 或 AuditLog 落库并在详情返回。
4. 实例详情没有审批日志（AuditLog）与抄送记录（ccRecords）的展示数据（`instance.ccRecords` 存在但引擎未写入）；当前详情页用任务列表展示节点进度与处理结果。若要在详情展示完整「审批记录 / 抄送」，需要详情接口带上 audit logs / cc。
5. **代理审批的待办未出现在代理人待办**：`GET /api/my-todo?assignee=` 只按 `task.assignee` 过滤，代理人在待办里看不到被代理的任务（`my-done` 的分支逻辑已把代理审批归到实际操作人）。建议 my-todo 也包含有效代理授权范围内、由当前用户可代办的任务，或在响应里加标记。
6. `my-done` 的 `taskId/instanceId` 是字符串、`my-todo` 是数字，前端已用 `Number()/String()` 兼容；无碍。

## 三、持久化验收记录（空 MySQL 库）

环境：

- MySQL：本机独立实例 `127.0.0.1:3307`（MySQL Server 9.6，数据目录 `D:\mysql-demo\data`，root 无密码），数据库 `lowcode_demo`
- 初始化：`DROP/CREATE DATABASE` → `pnpm --filter @lowcode/server db:migrate` → `db:seed`
  - 种子：部门 3、用户 8、示例表单 #1（请假申请：请假天数 / 请假原因）、示例流程 #1（开始 → 主管审批 u-1001 → 结束）
  - 验收前 `flowinstance` 0 行、`task` 0 行（空库）
- 服务：`pnpm --filter @lowcode/server start:dev`（`DATABASE_URL=mysql://root@127.0.0.1:3307/lowcode_demo`，端口 3001）

执行（页面上真实操作，Playwright 驱动）：

1. 运行页（MySQL 后端）→ 当前身份切到 `u-4001`（同部门同事）→ 发起申请 → 选「请假审批（示例）」→ 请假天数 `2`、请假原因 `整合验收` → 发起申请
   - `POST /platform-api/api/instances` 返回 201，**实例 ID = 1**
   - 抽屉显示「实例 #1」，状态「审批中」，当前节点「主管审批」
2. 当前身份切到 `u-1001`（张馨悦）→ 待办出现「实例 #1 · 主管审批」→ 处理 → 同意
   - `POST /platform-api/api/tasks/1/act` 返回 201
3. 当前身份 `u-1001` → 已办 → 出现「实例 #1 · 主管审批 · 已同意」
4. 接口核对：`GET /api/instances/1` → `status=COMPLETED`、`currentNode=end`、`tasks=[#1 t1 u-1001 APPROVED]`；`GET /api/my-done?assignee=u-1001` 含 `{taskId:"1", instanceId:"1", nodeName:"主管审批", status:"APPROVED"}`；`my-done?assignee=u-4001` 为空

重启验证：

| 项目                      | 重启前                                                                                      | 重启后                                      |
| ------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- |
| server 监听进程           | PID 31508                                                                                   | PID 45504（旧进程已退出，端口先释放再启动） |
| `GET /api/instances/1`    | `INSTANCE #1 status=COMPLETED node=end startedBy=u-4001 createdAt=2026-12-19T07:06:33.154Z` | 同左，字段完全一致                          |
| formSnapshot              | `{"days":2,"reason":"整合验收"}`                                                            | 同左                                        |
| tasks                     | `#1 t1 u-1001 APPROVED`                                                                     | 同左                                        |
| `my-done?assignee=u-1001` | `inst#1 主管审批 APPROVED`                                                                  | 同左                                        |

结论：发起 → 审批 → 已办 全链路走 MySQL；重启后端进程后同一实例（#1）的字段、状态、任务、已办记录不变，满足持久化验收。

复跑命令：

```bash
# 1) MySQL（示例用独立端口 3307，避免影响本机 MySQL 服务）
# 2) cd D:\project\low_code_platform
$env:DATABASE_URL = "mysql://root@127.0.0.1:3307/lowcode_demo"
pnpm --filter @lowcode/server db:migrate
pnpm --filter @lowcode/server db:seed
pnpm --filter @lowcode/server start:dev          # 3001

# 3) 浏览器 e2e（需要 3001 已起；Playwright 会拉起 web/api/flow/form-designer）
cd apps/web
$env:INTEGRATION_E2E = "1"
pnpm exec playwright test e2e/integration.spec.ts -g "运行页（MySQL）"
```

## 四、复测记录：页面审批 + H06（拉取 codex/mysql-my-done bdc0fa5 后）

拉取 `codex/mysql-my-done` 最新提交 `bdc0fa5`（fix(server): align approval requests and H06 contract），合入 dev 后复测：

1. **页面审批（运行页 · MySQL 后端）**：Playwright 走真实页面，身份 u-4001 发起「请假审批（示例）」→ 返回实例 **#4** → 切 u-1001 待办「处理」→ 同意 → 已办出现「实例 #4 · 主管审批 · 已同意」，`GET /api/instances/4` 为 `COMPLETED`。用例通过（12.6s）。
2. **动作名兼容**：页面/接口使用小写 `approve` 也能被接受，实例推进到 `COMPLETED`（`bdc0fa5` 支持 approve/approved/reject/rejected/abstain/abstained 大小写与简写）。
3. **H06（已处理任务再次提交）**：对已完成实例上的已同意任务再次 `POST /api/tasks/:id/act`，返回 **HTTP 409 + `error.code = TASK_ALREADY_COMPLETED`**（不再落到 `INSTANCE_NOT_RUNNING`）。新增 E2E「H06：已处理任务再次审批返回 TASK_ALREADY_COMPLETED；页面动作名 approve 兼容」通过（7.6s）。
4. 回归：`apps/server` 单测 279 通过（含新增 controller 用例）；`pnpm verify` 全绿。

## 五、字段权限与审批意见接入（codex/mysql-my-done f676352）

合并 `f676352 feat(server): honor approval field permissions and record comments` 后，运行页（MySQL）已接入：

- **字段权限**：`GET /platform-api/api/instances/:id` 返回 `fieldPermissions: [{ field, readonly?, hidden? }]`（当前节点）
  - 运行页详情表单按此渲染：`hidden` 字段不显示；`readonly: true` 或未显式配置 `readonly: false` 的字段置灰；`readonly: false` 且非隐藏的字段可编辑
  - 页面审批提交时把当前表单值连同 `comment` 一起发给 `POST /platform-api/api/tasks/:id/act`；未改动字段原样回传，服务端只校验发生变化的字段
  - 服务端规则：有改动的字段必须在该节点显式配置 `readonly: false` 且不是隐藏字段，否则返回 **403 `FORBIDDEN`**（`details: [{field, reason}]`），原数据与任务状态不变
- **审批意见**：`act` 接收 `comment` 并写入审计日志；`GET /api/instances/:id` 的 `tasks[].comment`、`GET /api/my-done` 的 `comment` 都会返回；运行页任务时间轴与「已办」列表展示意见
- **详情新增顶层 `logs` 与 `ccRecords`**：运行页「审批记录」按 `action / actorId / createdAt / detail` 展示原始审计记录（TASK_APPROVAL / DELEGATED_APPROVAL / LATE_APPROVAL / TRANSFER_* 等映射为中文，detail 中 action、nodeId、principal、comment、reason 等拼成摘要）；「抄送记录」展示节点、接收人与时间，无则显示“无抄送”
- **回归**：整合 E2E 新增「字段权限与审批意见」用例（改只读/隐藏字段 403、原样回传+可改字段保存、comment 落库到 tasks[].comment / logs / my-done、详情返回 fieldPermissions/logs/ccRecords）；原「运行页（MySQL）发起→审批→查看已办」用例补充意见输入与已办意见断言。空 MySQL 库下 **integration.spec.ts 6 条全部通过**。
