# 交付说明（终版 · 2026-12-19 更新）

分支状态：`main` = `dev` = 最新提交（当前含 MySQL 数据库后端与运行页接入）。
数据库版入口、环境与容器说明见 [整合说明](integration.md)；运行页 MySQL 联调与持久化验收见 [mysql-runtime-acceptance.md](mysql-runtime-acceptance.md)；V1.2 自测修复记录见 [test-fixes-2026-12-19.md](test-fixes-2026-12-19.md)。

## 一、交付了什么

| 模块                | 位置                                                                                                                                                                                         | 状态                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 主平台（设计器）    | `apps/web`：9 物料、拖拽、属性面板、30 步撤销重做、本地草稿、模板库、预览、DSL                                                                                                               | 可用，E2E 覆盖                              |
| 新版表单 / 应用运行 | `apps/form-designer`（5175，主平台「新版表单」iframe）：14 物料、容器、源码编辑、联动、计算、手机预览、IndexedDB、流程设计器、应用运行、React 工程导出                                       | 可用，整合 E2E 覆盖                         |
| 流程设计器          | `apps/flow-designer`（5174，也内嵌主应用「流程」页签）：节点、连线、条件、会签、驳回、抄送、自动排版、发布检查、进度图、单步调试、A02 错误契约                                               | 可用，E2E 覆盖                              |
| 运行页              | `apps/web`「运行页」：默认 MySQL 后端（`/platform-api` → `apps/server:3001`），可切换演示后端（`/api` → `apps/api:3000`）；发起 / 待办 / 已办 / 详情 / 同意·驳回·弃权 / 转交（含转交收件箱） | 可用；MySQL 联调与持久化已验收              |
| 数据库后端          | `apps/server`：NestJS + Prisma + MySQL 8，表单 / 流程 / 发布快照 / 实例 / 任务 / 审批 / 编辑锁 / 幂等 / 转交与代理 / 基础数据 / 归档 / Ajv 校验 / React 工程导出；Swagger `/api-docs`        | 可用，单测 279 + 整合 E2E 5                 |
| 演示后端            | `apps/api`：原 JSON 文件引擎（设备借用示例：发起 / 待办 / 已办 / 审批 / 弃权 / 转交 / 会签 / 抄送）                                                                                          | 保留作演示；不含锁 / 代理 / 归档 / 代码生成 |
| 文档                | README、本文件、integration / mysql-runtime-acceptance / test-fixes / quantified-acceptance 等                                                                                               | 已更新                                      |

## 二、怎么跑

```powershell
cd D:\project\low_code_platform
pnpm install --frozen-lockfile
# 数据库版（MySQL 8）：先把 apps/server/.env.example 复制为 .env 并设置 DATABASE_URL
pnpm --filter @lowcode/server db:migrate
pnpm --filter @lowcode/server db:seed
pnpm dev      # web 5173 / server 3001 / api 3000 / flow-designer 5174 / form-designer 5175
# 或 Windows 双击 start-demo.cmd（会检查 .env 配置并提示）
```

页面：设计器 → 新版表单 → 流程 → 预览 → DSL → 模板 → 运行页；顶栏「帮助」有新手引导。

## 三、验收证据

| 条目                                          | 证据                                                                                                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 运行页 MySQL 发起 / 待办 / 已办 / 详情 / 转交 | `apps/web/src/runtime/MySQLRuntimePage.tsx` + `apps/web/src/api/platform.ts`；`docs/mysql-runtime-acceptance.md`；`integration.spec.ts`「运行页（MySQL）：发起 → 审批 → 查看已办」 |
| 持久化（空 MySQL 库重启查回同实例）           | `docs/mysql-runtime-acceptance.md` 第三节：实例 #1，重启前后 PID 31508→45504，status=COMPLETED、formSnapshot、任务、已办完全一致                                                   |
| 页面审批 / H06 复测                           | `docs/mysql-runtime-acceptance.md` 第四节：最新 `codex/mysql-my-done` bdc0fa5；页面实例 #4 通过；已处理任务再审批 409 TASK_ALREADY_COMPLETED；`integration.spec.ts` H06 用例       |
| V1.2 自测修复项                               | `docs/test-fixes-2026-12-19.md`（FT-13、FT-09、FT-06、FT-05/FT-20、ST-01/ST-02、NFT-01、RT-03 部分、NFT-03 部分、FT-17）+ `docs/quantified-acceptance.md`                          |
| 模板 / 新手引导                               | `docs/templates-and-help.md`（含 3 名新用户实测记录表）                                                                                                                            |

测试汇总：单测 **web 65 + api 33 + server 279 + expression 13 + 其余包 8 = 398**；Playwright 默认 **31 条** + 数据库整合 **5 条**；CI 四个 job（质量门禁 / 端到端 / 表单与数据库后端整合 / 提交信息规范）。

## 四、成员交付（当前状态）

| 成员               | 交付                                                                                                   | 状态                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| A（架构/引擎）     | 架构、DSL、流程引擎规则；数据库后端整合                                                                | 已合入 `dev`/`main`                         |
| B（表单设计器）    | 新版表单设计器 `apps/form-designer`（14 物料、源码编辑、手机预览、IndexedDB 等，`feature/form-new`）   | 已合入（作为 iframe 应用）                  |
| C（流程设计器）    | 流程设计器、发布检查、A02 错误契约、内嵌主应用、流程草稿/发布                                          | 已合入                                      |
| D（数据库后端）    | `apps/server` 数据库后端（Prisma/MySQL、锁、版本、发布快照、幂等、转交代理、基础数据、归档、代码生成） | 已合入；持续补 `codex/mysql-my-done` 对齐项 |
| E（工程化/运行页） | 工程化、渲染器（主平台）、运行页（演示 + MySQL）、模板库、量化验收、V1.2 自测修复、文档                | 已合入                                      |

## 五、已知缺口（如实说明）

1. **运行页（MySQL）**：字段权限、审批意见、审计日志/抄送、代理待办与已办归属、撤销申请（WITHDRAWN）、驳回三目标/会签重入、会签票数边界、安全条件求值均已对齐（f676352 / 4f5fa68，见 `docs/mysql-runtime-acceptance.md` 第五、六节）。仍待补：**代理授权的页面入口**（目前用接口创建）、**真实限流与离线补传**（本轮暂缓）。
2. **身份仍为演示方式**（`x-user-id`），没有正式登录鉴权 / 密码；测试报告需注明。
3. **两套后端并存**：数据库版 `apps/server:3001`（MySQL/Prisma）与演示版 `apps/api:3000`（JSON 文件），数据独立；旧演示后端不含编辑锁 / 代理 / 归档 / 代码生成。
4. **性能与易用性**：NFT-04（50 用户 5 分钟、≥1000 实例）、NFT-05（200 组件 / 30 节点 40 连线 3 轮）与 3 名真人 ≤30 分钟实测未完成；现有小样本 P95（≤6ms）与 50 节点 60.5 FPS 不足以替代。
5. **测试计划 V1.2 需按合并后的新代码复测**：上一轮修复项要勾选通过；编辑锁 / 代理 / 转交接受与超时 / 基础数据 / 归档 / 代码生成等已被 `apps/server` 覆盖的用例需要重新执行，不能沿用旧提交结论。
6. 模板库仅含表单（字段 + 规则）不含流程 DSL；流程设计器从零拖节点与发布错误定位 E2E 已通过（见 `docs/quantified-acceptance.md`）；NFT-05 全规模性能测试和 NFT-07 三名真人易用性测试仍未完成；GitHub Projects 看板未建。

## 六、收尾操作记录（2026-12-19）

- `main` 与 `dev` 保持同步（`main` 由 `dev` 快进）；仓库默认分支为 `dev`。
- `feature/form-new`、`feature/backend` 已合入 `dev`；`codex/mysql-my-done`（35d0c37 已办接口、bdc0fa5 审批请求与 H06 契约）已合入。
- PR #84（V1.2 自测修复）、#85（运行页接入 MySQL）、#86（拉取最新 my-done 并复测页面审批与 H06）已合并，CI 四 job 全绿。
- W1–W3 旧任务 issue 已按交付状态关闭 / 标注。
