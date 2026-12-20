# 运行页接入正式审批服务（E · FT-03 验收说明）

运行页（`apps/web` → 「运行页」页签）已从演示用的本地 mock 改为直接对接 `apps/api` 的审批服务。
本文记录：接口契约、页面能力、验收点与对应自动化用例、已知边界。

## 一、页面能力

| 区域     | 能力                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------- |
| 当前身份 | 从 `GET /api/users` 拉真实用户（导师审批人 / 院系审批人 / 设备管理员 / 设备负责人），切换后待办、已办自动刷新 |
| 发起申请 | 用「设备借用申请」表单填表；**校验不通过只提示，不创建实例、不产生待办**                                      |
| 待办     | 本人待处理任务，带会签进度 `n/m 已同意`；点「处理」打开实例抽屉                                               |
| 已办     | 本人已处理（同意 / 驳回 / 弃权）的任务，按处理时间倒序                                                        |
| 实例详情 | 状态、当前节点、表单（按当前节点字段权限置灰）、节点进度时间轴、任务/会签批次、抄送记录                       |
| 审批操作 | 同意 / 驳回 / **弃权** / **转交**（转交给其他用户，复用原任务并留 transfer 日志）                             |

## 二、接口

| 方法 | 路径                          | 说明                                                          |
| ---- | ----------------------------- | ------------------------------------------------------------- |
| GET  | `/api/my-todo?assignee=zhang` | 待办（兼容 `?user=`）                                         |
| GET  | `/api/my-done?assignee=zhang` | **已办**（本次新增）                                          |
| GET  | `/api/instance/:id`           | 实例详情，含 `fieldPermissions`、`ccRecords`、`logs`、`tasks` |
| POST | `/api/instances`              | 发起：`{ title, applicant, formData, flow? }`                 |
| POST | `/api/tasks/:id/act`          | `{ actor, action: approve \| reject \| abstain, comment? }`   |
| POST | `/api/tasks/:id/transfer`     | **转交**（本次新增）：`{ actor, toUser, comment? }`           |

错误契约走 A02：响应体 `{ error: { code, message, details?, requestId } }`，重复审批 409、非本人审批 403。
前端统一用 `apps/web/src/api/errors.ts` 的 `requestJSON` + `toDisplay()` 展示，不自己拼提示。

字段权限：实例详情返回当前节点的 `fieldPermissions: [{ field, readonly }]`，
`FormRenderer` 接到后把对应输入框置灰（只读），不需要运行页自己算。

## 三、会签与驳回

- 会签支持 `all` / `any` / `percentage`，弃权记为 `ABSTAINED`，不计入同意票，也不推进
- 驳回优先级高于同意票；会签任一人驳回即判定节点失败
- 驳回目标三种：`initiator`（回发起人）、`previous`（回上一节点）、`node`（回指定上游节点），
  重入时开启新批次（`batch + 1`），旧批次未处理任务置 `CANCELLED`
- 抄送节点只写 `ccRecords` 和一条 `cc` 日志，**不生成待办、无需确认**

## 四、验收点与自动化用例

`apps/web/e2e/runtime.spec.ts`（5 条，全部通过）：

| 验收点                   | 用例                                                                          |
| ------------------------ | ----------------------------------------------------------------------------- |
| 必填验证失败无实例或待办 | 全空提交 → 前端报错，`GET /api/instances` 数量不变                            |
| 字段权限展示             | 导师审批节点 `reason` 只读 → 抽屉里该输入框 `disabled`                        |
| 弃权                     | 会签节点弃权 → 任务 `ABSTAINED`，实例仍 `RUNNING`                             |
| 转交                     | 转交后任务 `assignee` 变更、日志含 `transfer`、页面显示「由 导师审批人 转交」 |
| 三种驳回目标             | initiator / previous / node 各一笔，断言回退节点与新批次                      |
| 抄送                     | `ccRecords` 一条、接收人正确、无待办、有 `cc` 日志                            |

运行方式：

```bash
pnpm --filter @lowcode/web exec playwright test e2e/runtime.spec.ts
```

`playwright.config.ts` 已同时拉起 web(5173) 与 api(3000)，CI 的 e2e job 覆盖同一套。

## 五、已知边界

- 数据库仍是 JSON 落盘（`apps/api/data/workflow.json`），重启保留但不支持并发多实例部署
- 转交是最小实现：改派 + 留痕，没有 24 小时超时退回、代理链/循环代理校验（D 的账号模块负责）
- 抄送记录只落实例；没有「抄送我的」独立列表
- 运行页只内置了设备借用模板，模板管理与导入导出属于 P1（FT-06）
