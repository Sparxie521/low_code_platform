# 低代码表单与流程设计器

> 让不会写代码的人，通过拖拽搭出「填表 + 审批」类应用；表单配置能导出成 DSL，最终目标是导出可本地运行的 React 工程。

软件设计与体系结构 · 第九组 · 当前进度：**第 16 周 · 交付版本（v0.6.0）**

---

## 2026-12-19 分支整合

`feature/form-new` 和 `feature/backend` 已合入。主应用新增「新版表单」入口，包含 14 种物料、源码编辑、移动端预览、数据库保存、流程设计与「应用运行」。在「应用运行」中选择已发布应用填报、处理待办、查看实例并导出 React 工程。

原设计器、模板和设备借用运行页继续保留；原演示接口使用 3000，新数据库后端使用 3001，两个入口的数据独立。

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

`pnpm dev` 一条命令起三个应用，都是能点、能填、能提交的真页面：

| 应用       | 地址                               | 现在能做什么                                                                                          |
| ---------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 表单设计器 | <http://localhost:5173>            | 拖拽加字段、属性面板、撤销重做、预览、DSL 导出、模板库、流程、运行页（申请 / 待办 / 已办 / 实例详情） |
| 后端       | <http://localhost:3000/api/health> | 健康检查 + 流程引擎（发起 / 待办 / 已办 / 审批 / 弃权 / 转交 / 实例详情）                             |
| 流程设计器 | <http://localhost:5174>            | 拖节点、连线、条件分支、会签配置、自动排版、小地图、流程进度、导出流程 DSL                            |

### 表单侧

- **9 个物料**：单行文本、多行文本、数字、下拉选择、日期、日期范围、人员选择、开关、计算字段
- **拖拽**：从左侧面板拖进画布，画布内拖动排序（dnd-kit）
- **属性面板**：改标题、字段名、必填、占位符、下拉选项、数字范围、计算表达式
- **撤销 / 重做**：30 步历史，`Ctrl+Z` / `Ctrl+Y`，顶栏也有按钮
- **预览**：同一份 DSL 渲染成可填表单，必填 / 数字范围 / 日期范围校验生效，提交后输出校验结果和 JSON
- **联动与计算**：`rules` 控制显隐 / 必填 / 只读（如「借用天数 > 7 时延期理由必填」），`computed` 字段自动求值（如「总价 = 单价 × 数量」）
- **草稿**：自动存浏览器本地，刷新不丢

### 审批侧（演示版）

「审批演示」页签里可以完整走一遍：

1. 填设备借用表单 → 点 **发起申请**
2. 切到 **张老师** 账号 → 待办里点开 → **同意**
3. 天数 > 7 时进入 **三人会签**，李主任 / 王管理员 / 赵老师各自同意
4. 全部同意 → 实例变 **已完成**；任意一人驳回 → **已驳回**

接口见 [docs/approval-demo.md](docs/approval-demo.md)：`POST /api/instances`、`GET /api/my-todo`、`POST /api/tasks/:id/act`、`GET /api/instances/:id`。

![第 6 周：拖拽、属性面板与撤销重做](docs/assets/week6-designer.png)

## 一条能演示的链路（约 2 分钟）

```bash
pnpm install && pnpm dev
```

1. 5173 →「设计器」→ **加载示例**：10 个字段、含联动规则
2. 选中「延期理由」，右侧属性面板改标题 → `Ctrl+Z` 撤回 → `Ctrl+Y` 重做
3. 切「预览」：选借用时间 `11-01 → 11-11` → 天数自动 11 → 延期理由变必填
4. 切「审批演示」：填表发起 → 切账号审批 → 会签 → 已完成
5. 5174 → 流程设计器：拖「开始 → 审批 → 结束」，点自动排版，导出 DSL

## 技术栈

| 层次     | 选型                                                                   | 状态                          |
| -------- | ---------------------------------------------------------------------- | ----------------------------- |
| 前端     | React 18 + TypeScript + Vite                                           | ✅                            |
| 状态     | Redux Toolkit（设计器，含撤销栈）                                      | ✅                            |
| UI       | Ant Design 5                                                           | ✅                            |
| 拖拽     | **@dnd-kit**（最初计划的 React-DnD 换成了 dnd-kit，Playwright 可驱动） | ✅                            |
| 流程画布 | React Flow + dagre 自动排版                                            | ✅                            |
| 表达式   | 自研求值器（词法 + 递归下降，不用 `eval`）                             | ✅                            |
| 后端     | NestJS（tsc 构建，dev 用 ts-node）                                     | ✅ 骨架 + 演示引擎            |
| 流程引擎 | 顺序流 + 排他网关 + 会签（全票 / 一票否决）                            | ✅ 演示版，内存存储           |
| DSL 校验 | JSON Schema + Ajv                                                      | ⏳ 未接入                     |
| 数据库   | Prisma + MySQL 8                                                       | ⏳ 未接入（引擎目前内存存储） |
| 代码生成 | 导出 React 工程                                                        | ⏳ 未接入                     |
| 测试     | Vitest（单测）+ Playwright（端到端）+ GitHub Actions                   | ✅                            |

## 目录结构

```
low_code_platform/
├─ apps/
│  ├─ web/                    表单设计器 / 预览 / 运行页（申请·待办·已办）
│  │  ├─ src/materials/       9 个物料（每个组件一个文件 + 注册中心）
│  │  ├─ src/designer/        组件面板、画布（拖拽）、属性面板
│  │  ├─ src/renderer/        DSL 渲染、联动规则、计算字段、校验
│  │  ├─ src/runtime/         运行页（申请 / 待办 / 已办 / 实例详情）
│  │  ├─ src/store/           设计器状态 + 30 步撤销栈
│  │  └─ e2e/                 Playwright 用例（22 条：设计器 / 预览 / 运行页 / 设备借用 / 流程设计器 / 性能）
│  ├─ api/                    NestJS：健康检查 + workflow 引擎/接口
│  └─ flow-designer/          流程设计器（独立应用，5174）
├─ packages/
│  ├─ dsl-schema/             DSL 类型（草案 v1-draft）
│  ├─ expression/             表达式求值（13 个单测）
│  ├─ materials/              物料协议与注册中心
│  ├─ renderer/               运行时渲染（占位）
│  └─ codegen/                代码生成（占位）
├─ docs/                      文档、竞品对比、看板配置、ADR、周报
├─ scripts/                   setup-github.ps1、verify.ps1
├─ .github/                   CI（quality / e2e / commitlint）
└─ .husky/                    pre-commit、commit-msg
```

## 快速开始

前置：Node ≥ 22、pnpm 11（`corepack enable` 或 `npm i -g pnpm@11`）、Git。

```bash
git clone https://github.com/Sparxie521/low_code_platform.git
cd low_code_platform
pnpm install     # 会装好 husky 钩子
pnpm dev         # web 5173 / api 3000 / flow-designer 5174
```

只起其中一个：

```bash
pnpm --filter @lowcode/web dev
pnpm --filter @lowcode/api dev
pnpm --filter @lowcode/flow-designer dev
```

### 一键启动（Windows）

不想敲命令就双击仓库根目录的 **`start-demo.cmd`**：首次会自动装依赖，然后起三个服务并打开浏览器；演示结束双击 **`stop-demo.cmd`** 停止（或直接关掉弹出的 `pnpm dev` 窗口）。

## 常用命令

| 命令                                  | 作用                                                         |
| ------------------------------------- | ------------------------------------------------------------ |
| `pnpm dev`                            | 并行起三个应用                                               |
| `pnpm build`                          | 递归构建（api 用 tsc，前端用 vite）                          |
| `pnpm lint` / `pnpm lint:fix`         | ESLint（零警告才算过）                                       |
| `pnpm format`                         | Prettier 格式化全仓库                                        |
| `pnpm typecheck`                      | 递归 `tsc --noEmit`                                          |
| `pnpm test`                           | 递归跑 Vitest 单测                                           |
| `pnpm verify`                         | 本地跑一遍 CI 的四步                                         |
| `pnpm --filter @lowcode/web test:e2e` | 跑 Playwright 端到端（首次需 `playwright install chromium`） |
| `pwsh scripts/verify.ps1`             | 同上，带每步耗时；`-SkipBuild` 跳过构建                      |

## 测试与 CI

- 单测：web 65 个、api 26 个、expression 13 个、其余包 8 个
- 端到端：27 条 Playwright 用例（三个应用一起跑）：设计器、预览、运行页、模板库、设备借用边界、流程设计器、接口 P95 与画布帧率
- CI 三个 job：质量门禁（lint / typecheck / test / build）、端到端（Chromium）、PR 提交信息校验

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

| 周  | 主题       | 计划里程碑                 | 现状                                      |
| --- | ---------- | -------------------------- | ----------------------------------------- |
| W1  | 调研与设计 | 架构、仓库、CI             | ✅ 完成                                   |
| W2  | 基础框架   | 物料、画布、预览、数据链路 | ✅ 完成                                   |
| W3  | 设计器核心 | 两个设计器生成合法 DSL     | 🟡 表单侧完成；流程设计器仍是独立应用     |
| W4  | 分支与会签 | 网关、会签、驳回           | 🟡 引擎演示版完成（未接数据库）           |
| W5  | 端到端集成 | 设计 → 审批结束            | 🟡 演示链路可跑通；正式后端未接入         |
| W6  | 功能增强   | 代码生成、调试模式、模板   | ⏳ 进行中（拖拽/属性/审批链路已提前完成） |
| W7  | 完善与文档 | 功能冻结，只修缺陷         | ⏳                                        |
| W8  | 对抗准备   | 稳定版、演练、答辩         | ⏳                                        |

## 当前限制

- 流程引擎的数据在**内存**里，重启 api 就清空；D 的 Prisma 接入后替换 `WorkflowService` 存储即可
- 驳回只会把实例置为「已驳回」，没有「退回发起人重提」；撤回、转交、或签、并行网关未实现
- 设计器还不能可视化配置联动规则，`rules` 目前写在示例 DSL 里
- 流程设计器（5174）还没并进主应用，演示时是两个页面
- 代码生成、移动端预览、Ajv 校验未接入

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
- [交付说明（终版）](docs/final-delivery.md)
- [ADR 0001：工程化选型](docs/adr/0001-monorepo-toolchain.md)

## 交付状态

- [x] monorepo（3 个应用 + 5 个包）、ESLint / Prettier / Husky / commitlint
- [x] CI：质量门禁 + 端到端（Playwright）+ 提交信息校验
- [x] 表单设计器：9 个物料、拖拽、属性面板、撤销重做、草稿
- [x] 运行时：联动、计算字段、校验结果、待办页骨架
- [x] 审批链路：发起 / 待办 / 已办 / 同意 / 驳回 / 弃权 / 转交 / 会签 / 抄送（运行页已接入 api）
- [x] 模板库（请假 / 报销 / 设备借用）：复制、改名、改说明、保存、删除、复用 + 新手引导
- [x] 流程设计器：分支、会签配置、自动排版、小地图、进度图
- [x] 竞品对比表、看板任务清单、周报与 ADR
- [ ] Prisma + MySQL 落库、Ajv 校验、代码生成
- [ ] 流程设计器并入 `apps/web`、移动端预览
- [ ] GitHub Projects 看板（Issues 已建，Project 板待建）
