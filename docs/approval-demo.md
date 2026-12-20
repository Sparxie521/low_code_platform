# 审批链路（第 6 周演示版）

E 在 D 的接口合入前先垫的一版**可运行的审批链路**：表单填完 → 发起实例 → 切账号审批 → 会签 → 结束。

## 接口

| 方法 | 路径                      | 说明                                                             |
| ---- | ------------------------- | ---------------------------------------------------------------- |
| POST | `/api/instances`          | 发起：`{ title?, applicant?, formData }`，返回实例（含当前待办） |
| GET  | `/api/my-todo?user=zhang` | 某人的待办（含会签进度 `countersign.approved/total`）            |
| POST | `/api/tasks/:id/act`      | 审批：`{ actor, action: 'approve' \| 'reject', comment? }`       |
| GET  | `/api/instances/:id`      | 实例详情（表单数据、任务、审批记录）                             |
| GET  | `/api/instances`          | 全部实例                                                         |
| GET  | `/api/flow`               | 演示用流程 DSL                                                   |
| GET  | `/api/users`              | 演示用户                                                         |

## 演示用流程

```
开始 → 导师审批(zhang) → 天数分支(days > 7) ─┬─ 是 → 设备会签(li, wang, zhao，全票通过) → 结束
                                            └─ 否 → 结束
```

- 排他网关按连线 `condition` 选路，没有命中走 `default` 分支
- 会签：每人一条待办，**全部同意才推进**；任意一人驳回 → 实例 `REJECTED`（一票否决）
- 实例状态：`RUNNING / COMPLETED / REJECTED`

## 演示步骤

1. `pnpm dev`（api 3000、web 5173）
2. 打开 5173 → **审批演示**页签
3. 填「借用天数 = 10」和必填项 → 点**发起申请**
4. 右上角切账号到 **导师审批人** → 待办里点这条 → **同意**
5. 切到 **院系审批人 / 设备管理员 / 设备负责人**，各同意一次
6. 全部同意后实例变成「已完成」；换 `借用天数 = 3` 再走一遍，导师同意后直接结束
7. 想演示驳回：任一节点点「驳回」，实例立刻变「已驳回」

## 边界（故意没做）

- **数据存内存**，重启 api 就清空；D 的 Prisma 合进来后替换 `WorkflowService` 的存储即可
- 驳回只会把实例置为 `REJECTED`，没有「退回发起人重新提交」
- 撤回、转交、或签（any）、并行网关：**未实现**，按会上安排留到后续
- 审批人来源只支持固定的 `user`，角色 / 部门 / 表单字段来源没解析

## 文件

- `apps/api/src/workflow/engine.ts`：状态推进（纯逻辑，有 8 个单测）
- `apps/api/src/workflow/workflow.service.ts`：内存存储 + 演示流程
- `apps/web/src/runtime/ApprovalDemo.tsx`：演示页
- `apps/web/src/api/workflow.ts`：接口封装
