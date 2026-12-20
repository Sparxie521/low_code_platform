# 低代码表单与流程设计器

> 让不会写代码的人，通过拖拽搭出「填表 + 审批」类应用；表单配置能导出成 DSL，最终目标是导出可本地运行的 React 工程。

软件设计与体系结构 · 第九组 · 当前进度：**第 16 周 · 交付版本（v0.6.0）**

---

## 2026-12-19 分支整合

`feature/form-new` 和 `feature/backend` 已合入。主应用新增「新版表单」入口，包含 14 种物料、源码编辑、移动端预览、数据库保存、流程设计与「应用运行」。在「应用运行」中选择已发布应用填报、处理待办、查看实例并导出 React 工程。

原设计器、模板和设备借用运行页继续保留；原演示接口使用 3000，新数据库后端使用 3001，两个入口的数据独立。

主平台「运行页」已接通两套后端：默认 **MySQL 后端**（`/platform-api` → `apps/server:3001`），页签顶部「运行数据源」可切回原演示后端（`/api` → `apps/api:3000`）。MySQL 版的发起 / 待办 / 已办 / 详情 / 审批 / 转交联调与持久化验收见 [docs/mysql-runtime-acceptance.md](docs/mysql-runtime-acceptance.md)。

首次使用数据库版：在 `apps/server/.env` 设置自己的 `DATABASE_URL`，再在仓库根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm --filter @lowcode/server db:migrate
pnpm --filter @lowcode/server db:seed
pnpm dev
```

迁移命令适用于空库或已按迁移管理的库。已有通过 `db push` 建立的数据库，请先备份并核对迁移记录，见 [整合说明](docs/integration.md)。种子数据仅用于开发演示。

打开 http://localhost:5173，选择「新版表单」。独立表单入口为 http://localhost:5175/form-designer/，数据库 API 文档为 http://localhost:3001/api-docs。

## 现在能跑的是什么

`pnpm dev` 一条命令并行起所有应用（数据库版需先按上一节配置 `apps/server/.env` 并迁移、seed）：

| 应用           | 地址                                   | 现在能做什么                                                                                                                                               |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主应用         | <http://localhost:5173>                | 设计器（9 物料）、新版表单（iframe 5175）、流程、预览、DSL、模板库、运行页（MySQL / 演示数据源可切）                                                       |
| 数据库后端     | <http://localhost:3001/health>         | NestJS + Prisma + MySQL：表单 / 流程 / 发布快照 / 实例 / 待办 / 已办 / 审批 / 转交代理 / 编辑锁 / 基础数据 / 归档 / React 工程导出；Swagger 在 `/api-docs` |
| 演示后端       | <http://localhost:3000/api/health>     | 原 JSON 文件引擎：设备借用示例（发起 / 待办 / 已办 / 审批 / 弃权 / 转交）                                                                                  |
| 流程设计器     | <http://localhost:5174>                | 节点、连线、条件、会签、驳回、自动排版、进度图、导出 DSL（也内嵌主应用「流程」页签）                                                                       |
| 新版表单设计器 | <http://localhost:5175/form-designer/> | 14 种物料、容器、源码编辑、联动、计算、手机预览、IndexedDB 草稿、流程设计、应用运行、React 工程导出                                                        |

### 表单侧

- **9 个物料**：单行文本、多行文本、数字、下拉选择、日期、日期范围、人员选择、开关、计算字段
- **拖拽**：从左侧面板拖进画布，画布内拖动排序（dnd-kit）
- **属性面板**：改标题、字段名、必填、占位符、下拉选项、数字范围、计算表达式
- **撤销 / 重做**：30 步历史，`Ctrl+Z` / `Ctrl+Y`，顶栏也有按钮
- **预览**：同一份 DSL 渲染成可填表单，必填 / 数字范围 / 日期范围校验生效，提交后输出校验结果和 JSON
- **联动与计算**：`rules` 控制显隐 / 必填 / 只读（如「借用天数 > 7 时延期理由必填」），`computed` 字段自动求值（如「总价 = 单价 × 数量」）
- **草稿**：自动存浏览器本地，刷新不丢

### 运行页（审批）

「运行页」默认走 **MySQL 后端**（`/platform-api` → `apps/server:3001`），顶部「运行数据源」可切换「演示后端」：

- **MySQL 版**：选身份（种子用户 `u-1001`…`u-4001`）→「发起申请」选流程（如「请假审批（示例）」）→ 切审批人账号在「待办」处理 →「已办」查看本人 / 代理处理记录；支持同意 / 驳回 / 弃权 / 转交（含转交收件箱接受 / 拒绝）；实例详情展示表单回显、状态、节点进度与任务记录
- **演示版**（原设备借用示例，`/api` → 3000）：填设备借用表单 → 发起 → 导师审批人同意 → 天数 > 7 进三人会签（院系审批人 / 设备管理员 / 设备负责人）→ 完成 / 驳回
- MySQL 版接口契约、联调差异与持久化验收见 [docs/mysql-runtime-acceptance.md](docs/mysql-runtime-acceptance.md)；演示版接口见 [docs/approval-demo.md](docs/approval-demo.md)

![第 6 周：拖拽、属性面板与撤销重做](docs/assets/week6-designer.png)

## 一条能演示的链路（约 2 分钟）

```bash
pnpm install && pnpm dev
```

1. 5173 →「设计器」→ **加载示例**：10 个字段、含联动规则
2. 选中「延期理由」，右侧属性面板改标题 → `Ctrl+Z` 撤回 → `Ctrl+Y` 重做
3. 切「预览」：选借用时间 `11-01 → 11-11` → 天数自动 11 → 延期理由变必填
4. 切「运行页」（默认 MySQL 后端）：身份选 `u-4001` →「发起申请」填「请假审批（示例）」→ 切 `u-1001` 待办「处理」→ 同意 →「已办」看到记录（或切「演示后端」走设备借用会签示例）
5. 5174 / 「流程」页签 → 流程设计器：拖「开始 → 审批 → 结束」，点自动排版，导出 DSL

## 技术栈

| 层次     | 选型                                                                                             | 状态                                             |
| -------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| 前端     | React 18 + TypeScript + Vite                                                                     | ✅                                               |
| 状态     | Redux Toolkit（设计器，含撤销栈）                                                                | ✅                                               |
| UI       | Ant Design 5                                                                                     | ✅                                               |
| 拖拽     | **@dnd-kit**（最初计划的 React-DnD 换成了 dnd-kit，Playwright 可驱动）                           | ✅                                               |
| 流程画布 | React Flow + dagre 自动排版                                                                      | ✅                                               |
| 表达式   | 自研求值器（词法 + 递归下降，不用 `eval`）                                                       | ✅                                               |
| 后端     | NestJS：演示 `apps/api`（ts-node，JSON）+ 数据库 `apps/server`（Prisma Client）                  | ✅ 双后端                                        |
| 流程引擎 | 顺序流 + 排他网关 + 会签（all / any / percentage）+ 弃权 + 驳回三目标 + 转交代理 + 幂等 + 编辑锁 | ✅ `apps/server` 落 MySQL；`apps/api` 为演示版   |
| DSL 校验 | 共享 Schema + Ajv（非法输入定位）                                                                | ✅ 已接入（`apps/server`）                       |
| 数据库   | Prisma + MySQL 8                                                                                 | ✅ 已接入（`apps/server`；演示后端仍 JSON 落盘） |
| 代码生成 | 导出 React 工程（ZIP）                                                                           | ✅ 已接入（`apps/server` codegen）               |
| 测试     | Vitest（单测）+ Playwright（端到端）+ GitHub Actions                                             | ✅                                               |

## 目录结构

```
low_code_platform/
├─ apps/
│  ├─ web/                    主平台：设计器 / 新版表单入口 / 流程 / 预览 / DSL / 模板 / 运行页（MySQL + 演示双数据源）
│  ├─ server/                 NestJS + Prisma + MySQL 数据库后端（3001）：表单/流程/发布/引擎/转交代理/锁/归档/代码生成
│  ├─ form-designer/          新版表单设计器（5175，14 物料 / 源码编辑 / 手机预览 / 应用运行）
│  ├─ api/                    原演示后端（3000，JSON 文件）：设备借用示例引擎
│  │  ├─ src/materials/       9 个物料（每个组件一个文件 + 注册中心）
│  │  ├─ src/designer/        组件面板、画布（拖拽）、属性面板
│  │  ├─ src/renderer/        DSL 渲染、联动规则、计算字段、校验
│  │  │  ├─ src/runtime/         MySQLRuntimePage（默认，/platform-api）+ DemoRuntimePage（演示，/api）
│  │  ├─ src/store/           设计器状态 + 30 步撤销栈
│  │  └─ e2e/                 Playwright：默认 31 条 + 数据库整合 5 条（INTEGRATION_E2E=1）
│  └─ flow-designer/          流程设计器（5174，也可内嵌主应用「流程」页签）
├─ packages/
│  ├─ dsl-schema/             DSL 类型（草案 v1-draft）
│  ├─ expression/             表达式求值（13 个单测）
│  ├─ materials/              物料协议与注册中心
│  ├─ renderer/               运行时渲染（占位）
│  └─ codegen/                代码生成（占位）
├─ docs/                      文档、竞品对比、看板配置、ADR、周报
├─ scripts/                   setup-github.ps1、verify.ps1
├─ .github/                   CI（quality / e2e / integration / commitlint）
└─ .husky/                    pre-commit、commit-msg
```

## 快速开始

前置：Node ≥ 22、pnpm 11（`corepack enable` 或 `npm i -g pnpm@11`）、Git。

```bash
git clone https://github.com/Sparxie521/low_code_platform.git
cd low_code_platform
pnpm install     # 会装好 husky 钩子
pnpm dev         # web 5173 / server 3001 / api 3000 / flow-designer 5174 / form-designer 5175
```

只起其中一个：

```bash
pnpm --filter @lowcode/web dev
pnpm --filter @lowcode/server start:dev
pnpm --filter @lowcode/api dev
pnpm --filter @lowcode/flow-designer dev
pnpm --filter @lowcode/form-designer dev
```

### 一键启动（Windows）

不想敲命令就双击仓库根目录的 **`start-demo.cmd`**：首次会自动装依赖，然后按 `pnpm dev` 起全部服务并打开浏览器（数据库版需先按「2026-12-19 分支整合」配置 `apps/server/.env` 并 migrate / seed，脚本会检查并提示）；演示结束双击 **`stop-demo.cmd`** 停止全部端口（3000 / 3001 / 5173 / 5174 / 5175）。

## 常用命令

| 命令                                                                                        | 作用                                                                 |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm dev`                                                                                  | 并行起所有应用（web / server / api / flow-designer / form-designer） |
| `pnpm build`                                                                                | 递归构建（api 用 tsc，前端用 vite）                                  |
| `pnpm lint` / `pnpm lint:fix`                                                               | ESLint（零警告才算过）                                               |
| `pnpm format`                                                                               | Prettier 格式化全仓库                                                |
| `pnpm typecheck`                                                                            | 递归 `tsc --noEmit`                                                  |
| `pnpm test`                                                                                 | 递归跑 Vitest 单测                                                   |
| `pnpm verify`                                                                               | 本地跑一遍 CI 的四步                                                 |
| `pnpm --filter @lowcode/web test:e2e`                                                       | 跑 Playwright 端到端（首次需 `playwright install chromium`）         |
| `pwsh scripts/verify.ps1`                                                                   | 同上，带每步耗时；`-SkipBuild` 跳过构建                              |
| `pnpm --filter @lowcode/server db:migrate`                                                  | 数据库迁移（需要 `DATABASE_URL` / `apps/server/.env`）               |
| `pnpm --filter @lowcode/server db:seed`                                                     | 种子数据：部门、用户、示例表单与流程                                 |
| `INTEGRATION_E2E=1 pnpm --filter @lowcode/web exec playwright test e2e/integration.spec.ts` | 数据库整合端到端（需 MySQL 已迁移、seed，3001 可起）                 |

## 测试与 CI

- 单测：**web 65、api 33、server 279**、expression 13、其余包 8（合计 398 条，`pnpm test` 全绿）
- 端到端：默认 **31 条** Playwright（设计器 / 预览 / 运行页演示数据源 / 模板库 / 设备借用边界 / 流程设计器 / 性能）；数据库整合 **5 条**（`INTEGRATION_E2E=1`，MySQL：新版表单 → 数据库发布 → 导出 → 应用运行 → 运行页 MySQL 发起审批已办 → H06）
- CI 四个 job：质量门禁（lint / typecheck / test / build）、端到端（Chromium）、表单与数据库后端整合（MySQL 8 服务）、PR 提交信息校验

## 分支与提交

- `main` 只放能跑、CI 绿、可演示的代码；`dev` 是日常集成分支
- 功能分支 `feat/<scope>-<简述>`、`fix/<scope>-<简述>`，合并走 PR
- 提交信息 `<type>(<scope>): <中文简述>`，例：`feat(web): 设计器支持拖拽`
- 合并用 Squash；`dev` 只向前快进到 `main`

完整规则见 [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)。

## 分工

| 成员 | 角色        | 主要负责                                               | 备份 |
| ---- | ----------- | ------------------------------------------------------ | ---- |
| A    | 组长 / 架构 | 整体架构、DSL Schema、流程引擎（状态机、网关、会签）   | D    |
| B    | 前端 · 表单 | 表单设计器：画布、组件库、属性面板、联动、撤销重做     | C    |
| C    | 前端 · 流程 | 流程设计器：画布、节点配置、条件编辑、自动排版、进度图 | B    |
| D    | 后端        | NestJS 服务、数据库、DSL 校验与版本、代码生成          | A    |
| E    | 全栈 / 测试 | 仓库与工程化、渲染器、待办审批页、测试、文档           | B    |

## 8 周节奏与现状

| 周  | 主题       | 计划里程碑                 | 现状                                                       |
| --- | ---------- | -------------------------- | ---------------------------------------------------------- |
| W1  | 调研与设计 | 架构、仓库、CI             | ✅ 完成                                                    |
| W2  | 基础框架   | 物料、画布、预览、数据链路 | ✅ 完成                                                    |
| W3  | 设计器核心 | 两个设计器生成合法 DSL     | ✅ 完成（新版表单 14 物料 / 流程设计器内嵌）               |
| W4  | 分支与会签 | 网关、会签、驳回           | ✅ 完成（数据库版含 all/any/percentage、弃权、驳回三目标） |
| W5  | 端到端集成 | 设计 → 审批结束            | ✅ 完成（数据库版 + 演示版两条链路）                       |
| W6  | 功能增强   | 代码生成、调试模式、模板   | ✅ 完成（模板库、移动端预览、React 工程导出、调试面板）    |
| W7  | 完善与文档 | 功能冻结，只修缺陷         | ✅ 完成（V1.2 自测、修复字段权限/批次/幂等/表达式校验等）  |
| W8  | 对抗准备   | 稳定版、演练、答辩         | ✅ 交付版本（`main` = `dev`，交付说明与答辩材料已更新）    |

## 当前限制

- 两套后端并存且数据独立：数据库版 `apps/server:3001`（MySQL/Prisma）与演示版 `apps/api:3000`（JSON 文件）；运行页默认 MySQL，可切换演示数据源
- 运行页（MySQL）已接入字段权限、审批意见、审计日志/抄送、代理待办与撤销申请（4f5fa68）；仍待补：代理授权的页面入口（目前用接口创建）、真实限流与离线补传（本轮暂缓，见 [docs/mysql-runtime-acceptance.md](docs/mysql-runtime-acceptance.md) 第六节）
- 本地开发默认保留演示身份选择。正式登录使用现有账号与数据库会话，生产环境默认启用。

### 为现有账号开通密码登录

1. 配置服务端的 `DATABASE_URL`，运行 `pnpm --filter @lowcode/server db:migrate` 和 `pnpm --filter @lowcode/server build`。
2. 运行 `pnpm --filter @lowcode/server db:set-password admin`，把 `admin` 换成数据库中已有的账号名。命令会生成新密码，写入密码哈希，并注销该账号此前的会话。将新密码通过安全渠道交给账号本人。
3. 设置 `AUTH_MODE=password`，重启服务端后从主工作台登录。使用同源 `/platform-api` 代理，生产部署通过 HTTPS 提供页面和 API。会话默认有效 8 小时，可通过 `AUTH_SESSION_TTL_SECONDS` 调整。

本地开发和原有验收脚本需要演示身份时可显式设置 `AUTH_MODE=demo`。在密码模式下，业务接口以会话中的账号为准。

- 旧演示后端 `apps/api` 不含编辑锁 / 代理 / 归档 / 代码生成（这些能力在数据库版 `apps/server`）
- 完整性能压测（NFT-04 50 用户 5 分钟、NFT-05 200 组件 / 30 节点 3 轮）与 3 名真人 ≤30 分钟易用性实测未完成
- 模板库仅含表单（字段 + 规则），不含流程 DSL；流程设计器从零拖节点的 E2E 未补
- GitHub Projects 看板未建

## 文档索引

- [组员上手指南](docs/onboarding.md)
- [协作约定](docs/CONTRIBUTING.md)
- [看板与里程碑配置](docs/kanban-setup.md)
- [竞品对比与我们的取舍](docs/competitor-analysis.md)
- [第 5 周：集成用例与缺陷清单](docs/week5-qa.md)
- [审批链路说明](docs/approval-demo.md)
- [运行页接入与验收](docs/runtime-acceptance.md)
- [模板、新手引导与版本更新说明](docs/templates-and-help.md)
- [通用端到端与量化验收](docs/quantified-acceptance.md)
- [表单与数据库后端整合](docs/integration.md)
- [运行页接入 MySQL 与持久化验收](docs/mysql-runtime-acceptance.md)
- [自测问题修复记录（V1.2）](docs/test-fixes-2026-12-19.md)
- [交付说明（终版）](docs/final-delivery.md)
- [ADR 0001：工程化选型](docs/adr/0001-monorepo-toolchain.md)

## 交付状态

- [x] monorepo（5 个应用 + 5 个包）、ESLint / Prettier / Husky / commitlint
- [x] CI：质量门禁 + 端到端（Playwright）+ 表单与数据库后端整合（MySQL 8）+ 提交信息校验
- [x] 表单设计器：9 个物料、拖拽、属性面板、撤销重做、草稿；新版表单（iframe）：14 物料、源码编辑、手机预览、IndexedDB
- [x] 运行时：联动、计算字段、校验结果；演示后端运行页（设备借用、会签）
- [x] **MySQL 后端（apps/server）**：Prisma + MySQL 落库、Ajv 校验、实例/任务/审批、编辑锁、发布快照、版本隔离、幂等、转交与代理、基础数据、半年归档、React 工程导出
- [x] 运行页接入 MySQL：发起 / 待办 / 已办 / 详情 / 同意·驳回·弃权 / 转交（+ 转交收件箱），可切换演示后端
- [x] 模板库（请假 / 报销 / 设备借用）：复制、改名、改说明、保存、删除、复用 + 新手引导
- [x] 流程设计器：分支、会签配置、自动排版、小地图、进度图；已内嵌主应用「流程」页签
- [x] 竞品对比表、看板任务清单、周报与 ADR
- [ ] 完整性能压测与 3 名真人易用性实测
- [ ] 运行页与数据库后端剩余对齐项（审批意见落库、详情审计日志/抄送、代理待办）
- [ ] GitHub Projects 看板（Issues 已建，Project 板待建）
