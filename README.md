# 低代码表单与流程设计器

> 让不会写代码的人，通过拖拽搭出「填表 + 审批」类应用；并且能把表单导出成**可本地运行**的 React 工程。

软件设计与体系结构 · 8 周课程项目 · 当前进度：**第 2 周（基础框架）**

---

## 现在能跑的是什么

第 1 周把「装依赖 → 起服务 → 提交 → CI 变绿」的链路打通；第 2 周表单侧已经能真正用起来：

- `pnpm dev` 同时起三个应用：前端 <http://localhost:5173>、后端 <http://localhost:3000>、流程设计器 <http://localhost:5174>
- 前端 `/api/*` 通过 Vite 代理转给后端，开发时不用配跨域
- `GET /api/health` 返回 `{ "status": "ok" }`
- **表单设计器**：6 个基础组件（单行文本 / 多行文本 / 数字 / 下拉 / 日期 / 开关）加进画布、上下排序、删除，画布自动存浏览器本地（刷新还在）
- **预览**：同一份 DSL 渲染出可填写的表单，必填校验生效，提交后能看到 JSON
- **DSL**：随时查看 / 复制当前表单的 DSL，就是给 A 的 Schema 和 D 的接口用的合同
- 8 个 workspace 包（3 个应用 + 5 个包）各就各位，B / C / D 可以直接在自己的目录里开工
- 提交前自动 lint + 格式化，提交信息不合规范会被拦下；PR 上 CI 跑 lint / 类型检查 / 单测 / 构建

![第 2 周：六个基础组件、画布与预览](docs/assets/week2-designer.png)

## 技术栈

| 层次      | 选型                                                    | 为什么                                      |
| --------- | ------------------------------------------------------- | ------------------------------------------- |
| 前端框架  | React 18 + TypeScript + Vite                            | 拖拽、流程图相关生态最全                    |
| 状态管理  | Redux Toolkit（设计器）/ Zustand（页面态）              | 设计器要撤销重做，放 Redux 好做             |
| UI        | Ant Design 5                                            | 表单组件齐全，省时间                        |
| 表单拖拽  | React-DnD（第 2 周接入）                                | 支持拖进容器嵌套                            |
| 流程画布  | React Flow + dagre（第 2 周接入）                       | 自定义节点、自动排版                        |
| 代码编辑  | Monaco Editor（第 3 周接入）                            | 编辑 DSL 与条件表达式，带补全               |
| DSL 校验  | JSON Schema + Ajv（第 2 周接入）                        | 前后端共用一份 Schema                       |
| 后端      | Node.js + NestJS + Prisma + MySQL 8（第 2 周接 Prisma） | 前后端同一种语言，类型定义可共用            |
| 表达式    | jsep + 自研求值器（第 2 周实现）                        | 条件解析成语法树再算，不用 `eval`           |
| 测试/工程 | Vitest · Playwright · pnpm workspace · GitHub Actions   | 单测 + 端到端 + 一个仓库多包 + 提交自动检查 |

## 目录结构

```
lowcode-platform/
├─ apps/
│  ├─ web/                 前端：表单设计器 / 运行时页面（B、E）
│  ├─ api/                 后端：DSL 校验与版本、流程引擎、代码生成、用户（D）
│  └─ flow-designer/       流程设计器原型：画布、节点面板、连线、DSL 导出（C）
├─ packages/
│  ├─ dsl-schema/          表单与流程 DSL 的类型 + JSON Schema + Ajv（A）
│  ├─ expression/          条件表达式解析与求值（A）
│  ├─ materials/           物料协议与注册中心（E + B）
│  ├─ renderer/            运行时表单渲染（E）
│  └─ codegen/             导出 React 工程（D）
├─ docs/                   文档、竞品对比、看板配置、ADR
├─ scripts/                setup-github.ps1、verify.ps1
├─ .github/                CI、Issue / PR 模板
└─ .husky/                 pre-commit、commit-msg
```

各包当前都是**能编译、能测试的占位实现**：真正的逻辑按第 2–6 周的分工往里填，接口草案见各包 `src/index.ts` 的注释。

> `apps/flow-designer` 是 C 在第 2 周交的画布原型，独立跑在 5174，和 `apps/web` 用同一套 React / Vite / Ant Design 版本。
> 第 3 周把可复用的画布与 DSL 代码并进 `apps/web`，这个应用随后删除——不要在两处并行加功能。

## 快速开始

前置：Node ≥ 22、pnpm 11（`corepack enable` 或 `npm i -g pnpm@11`）、Git。

```bash
git clone https://github.com/Sparxie521/low_code_platform.git
cd low_code_platform
pnpm install          # 会顺带装好 husky 钩子
pnpm dev              # web 5173 / api 3000 / flow-designer 5174
```

浏览器打开 <http://localhost:5173>，页面能出来、控制台无报错，就说明环境没问题。
后端自检：<http://localhost:3000/api/health>。流程设计器：<http://localhost:5174>。

只想起其中一个：

```bash
pnpm --filter @lowcode/web dev
pnpm --filter @lowcode/api dev
pnpm --filter @lowcode/flow-designer dev
```

## 常用命令

| 命令                      | 作用                                            |
| ------------------------- | ----------------------------------------------- |
| `pnpm dev`                | 并行起所有应用（web / api / flow-designer）     |
| `pnpm build`              | 递归构建所有包（后端 `tsc`，前端 `vite build`） |
| `pnpm lint`               | ESLint（零警告才算过）                          |
| `pnpm lint:fix`           | ESLint 自动修复                                 |
| `pnpm format`             | Prettier 格式化全仓库                           |
| `pnpm typecheck`          | 递归 `tsc --noEmit`                             |
| `pnpm test`               | 递归跑 Vitest                                   |
| `pnpm verify`             | 本地跑一遍 CI 的四步（提交 PR 前必过）          |
| `pwsh scripts/verify.ps1` | 同上，带每步耗时；`-SkipBuild` 可跳过构建       |

## 分支与提交

- `main` 只放能跑、CI 绿、可演示的代码；`dev` 是日常集成分支
- 功能分支：`feat/<scope>-<简述>`、`fix/<scope>-<简述>`，例：`feat/materials-date-picker`
- 合并走 PR，至少 1 人评审；PR 模板里有自测清单
- 提交信息：`<type>(<scope>): <中文简述>`，例：`feat(renderer): 支持 visibleWhen 联动`
- 一次提交只做一件事；不要提交 `dist/`、`node_modules/`

完整规则见 [CONTRIBUTING.md](docs/CONTRIBUTING.md)，新人上手见 [docs/onboarding.md](docs/onboarding.md)。

## 分工

| 成员 | 角色        | 主要负责                                                                 | 备份 |
| ---- | ----------- | ------------------------------------------------------------------------ | ---- |
| A    | 组长 / 架构 | 整体架构、DSL Schema、流程引擎（状态机、网关、会签）、进度与代码评审     | D    |
| B    | 前端 · 表单 | 表单设计器：拖拽画布、组件库、属性面板、联动、撤销重做、物料插件体系     | C    |
| C    | 前端 · 流程 | 流程设计器：画布、节点配置、条件编辑、发布前检查、调试面板、Monaco       | B    |
| D    | 后端        | NestJS 服务、数据库、DSL 校验与版本、代码生成器、用户角色部门            | A    |
| E    | 全栈 / 测试 | 仓库与工程化、运行时（渲染器、待办审批页、进度图）、测试、文档、对抗演练 | B    |

## 8 周节奏

| 周  | 主题       | 里程碑                                           |
| --- | ---------- | ------------------------------------------------ |
| W1  | 调研与设计 | 架构定型：DSL Schema v1 评审通过、仓库和 CI 搭好 |
| W2  | 基础框架   | 各模块在 Schema v1 上搭起来，能互相调用          |
| W3  | 设计器核心 | 两个设计器能生成合法 DSL 并保存到后端            |
| W4  | 分支与会签 | 条件分支、会签 / 或签能跑通                      |
| W5  | 端到端集成 | demo 从设计到审批结束，两条分支都走通            |
| W6  | 功能增强   | 代码生成、调试模式、模板                         |
| W7  | 完善与文档 | 功能冻结，只修缺陷                               |
| W8  | 对抗准备   | 稳定版上线、两次演练、答辩材料                   |

## 文档索引

- [组员上手指南](docs/onboarding.md)
- [协作约定](docs/CONTRIBUTING.md)
- [看板与里程碑配置](docs/kanban-setup.md)
- [竞品对比与我们的取舍](docs/competitor-analysis.md)
- [第 1 周交付说明](docs/week1-report.md)
- [ADR 0001：工程化选型](docs/adr/0001-monorepo-toolchain.md)

## 交付状态

- [x] monorepo 目录与 7 个 workspace 包（apps/web、apps/api、packages/*）
- [x] ESLint（扁平配置）+ Prettier + EditorConfig
- [x] Husky + lint-staged + commitlint（提交即检查）
- [x] GitHub Actions：lint / typecheck / test / build + PR 提交信息校验
- [x] Issue / PR 模板、标签与里程碑脚本、42 条任务清单
- [x] 竞品对比表（7 个产品）
- [ ] 在 GitHub 上跑通第一次 CI（仓库地址要等推送后确认）
- [ ] GitHub Projects 看板（需要在网页上建，步骤见文档）
