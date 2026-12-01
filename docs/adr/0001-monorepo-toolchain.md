# ADR 0001：工程化选型

- 状态：已接受
- 日期：2026-10（第 1 周）
- 决策人：E（记录），A（评审）

## 背景

5 个人、8 周、一个仓库、一台 CI。技术栈已经定了（React 18 + TS + Vite / NestJS + Prisma + MySQL），这里只决定"怎么把代码组织起来、怎么保证合进来的东西不坏"。

约束：

- 组员水平不一，有人第一次用 monorepo、第一次写 PR
- Windows / macOS 混用，换行符、脚本执行方式都不一样
- 课程项目每周都要演示，**构建链路不能成为每周的负担**
- 没有服务器预算，CI 只能用 GitHub 免费额度
- 第 1 周要能立刻开工，不能花三天调工具链

## 决策

### 1. 用 pnpm workspace，不用 Turborepo / Nx

`apps/*` + `packages/*`，依赖只装一份，包之间用 `workspace:*` 引用。

不引 Turborepo 的原因：8 个包、构建 15 秒，远程缓存带来的收益抵不上"多一层配置 + 出问题没人会调"的成本。等构建真的超过 2 分钟再考虑。

### 2. 全仓库一份 ESLint 扁平配置

`eslint.config.mjs` 放根目录，所有包共用；不搞 per-package 配置，避免"B 的文件 C 的规则"。

### 3. 格式全交给 Prettier，ESLint 不管格式

这样 PR 里不会出现缩进、引号的争论。`eslint-config-prettier` 关掉冲突规则。

### 4. 提交即检查：husky + lint-staged + commitlint

- `pre-commit`：只对**暂存区**文件跑 `eslint --fix` + `prettier --write`
- `commit-msg`：校验 `<type>(<scope>): <简述>`

理由：错误在本地 2 秒内暴露，比推到 CI 再等 1 分钟便宜得多。CI 仍然跑一遍，防止有人 `--no-verify`。

### 5. packages 用 tsc 直接编译，不上打包器

每个包的 `exports` 指向 `dist/index.js` + `dist/index.d.ts`，由 `tsc -p tsconfig.build.json` 产出。

现在不引 tsup / rollup，因为包还只是类型和几个函数；等某个包要被 Node 直接消费、或者需要多入口时再换。**代价**：包之间暂时不做跨包 import（会触发 rootDir 报错），所以第 1 周的包都是独立的；第 2 周 A 接 `dsl-schema` 时如果遇到这个限制，按需改成 tsup。

### 6. CI 一个 job 顺序跑四步

`lint → typecheck → test → build`，加一个只在 PR 上跑的 `commitlint` job。

不拆矩阵、不并行：错误信息按顺序出现更好读，5 分钟能跑完，没有必要优化。

### 7. 版本钉死：Node 22 + pnpm 11

`packageManager` 字段 + `engines` 两处一致（`.nvmrc` 已删，少一处要同步的版本号）；CI 的 `pnpm/action-setup` 直接读 `packageManager`，不会出现"本地 11、CI 9"的惨案。

### 8. 依赖安装脚本走白名单

pnpm 11 默认禁止依赖执行安装脚本。`pnpm-workspace.yaml` 的 `allowBuilds` 里只放 `esbuild`（Vite / Vitest 的原生二进制）和 `@nestjs/core`（官方 postinstall）。新加依赖时如果 pnpm 报 `ERR_PNPM_IGNORED_BUILDS`，先看是被谁拦的，再决定要不要放行。

### 9. 前端产物不做提前优化

`chunkSizeWarningLimit` 调到 1000 kB，先接受 Ant Design 整包 600 kB。等路由多了再按路由做 dynamic import——第 1 周讨论拆包是浪费时间。

## 后果

**好的方面**

- 新人 15 分钟能跑起来，`pnpm verify` 一条命令等于 CI
- 提交历史干净，能按 type 过滤（`git log --grep="^feat"`）
- 包边界清楚，5 个人并行改动冲突少

**不好的方面**

- 每个包都要自己的 `tsconfig.json` + `tsconfig.build.json`，样板代码多（但照抄就行）
- husky 钩子在 Windows 上偶尔因为 Git Bash 路径问题失效，得手动 `pnpm install`
- eslint 扁平配置对新手不直观，改规则要去根目录
- 单 job CI 在依赖装得慢的时候要等 2–4 分钟

## 什么时候重新考虑

| 触发条件                             | 换什么                         |
| ------------------------------------ | ------------------------------ |
| 构建超过 2 分钟                      | Turborepo + 远程缓存           |
| 包要被 Node 直接 import 或需要多入口 | tsup + 条件 exports            |
| 加入 Playwright 端到端               | CI 拆成 quality + e2e 两个 job |
| 包数量超过 15 个                     | 按领域分 group，考虑 Nx        |
