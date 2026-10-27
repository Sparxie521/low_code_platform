# 组员上手指南

目标：从零到页面跑起来，**15 分钟以内**。卡住先看文末「常见问题」，还不行就在群里问。

## 0. 装环境（只需一次）

| 工具 | 版本         | 怎么装                                                                                |
| ---- | ------------ | ------------------------------------------------------------------------------------- |
| Node | ≥ 22         | <https://nodejs.org>（选 LTS），或 `winget install OpenJS.NodeJS.LTS`                 |
| pnpm | 11           | `corepack enable` 然后 `corepack prepare pnpm@11 --activate`（或 `npm i -g pnpm@11`） |
| Git  | 任意较新版本 | <https://git-scm.com>                                                                 |

```bash
node -v      # v22.x 或更高
pnpm -v      # 11.x
git --version
```

> 磁盘紧张的话，先执行一次 `pnpm config set store-dir D:\pnpm-store`，把依赖缓存放到 D 盘，别把 C 盘塞满。

## 1. 拉代码

```bash
git clone https://github.com/Sparxie521/low_code_platform.git
cd low_code_platform
```

## 2. 装依赖

```bash
pnpm install
```

装完会顺手执行 `prepare`，把 husky 钩子装进 `.git/hooks`。看到 `Done` 就对了。

## 3. 起服务

```bash
pnpm dev
```

- 前端 <http://localhost:5173>
- 后端 <http://localhost:3000/api/health>

前端页面能看到「低代码表单与流程设计器」和模块状态卡片，就说明前后端都通了（页面上的 `/api/health` 走的是代理）。

## 4. 自查一遍

```bash
pnpm verify          # lint + typecheck + test + build
```

四条全绿，你本地就和 CI 一致了。提交 PR 前必须过这一步。

## 5. 认领任务、开工

1. 打开 GitHub Projects 看板，找自己名下的卡
2. 卡拖到「进行中」
3. 从 `dev` 切分支：`git switch -c feat/<scope>-<简述>`
4. 写完提交（提交信息规范见 [CONTRIBUTING.md](../CONTRIBUTING.md)）
5. 提 PR，把卡拖到「评审中」

## 我该往哪个目录写代码

| 你是 | 主要目录                                                                               |
| ---- | -------------------------------------------------------------------------------------- |
| A    | `packages/dsl-schema`、`packages/expression`、`apps/api` 的引擎部分                    |
| B    | `apps/web/src/designer`、`apps/web/src/materials`（与 E 共用）                         |
| C    | `apps/web/src/flow`                                                                    |
| D    | `apps/api`、`apps/api/prisma`                                                          |
| E    | `apps/web/src/runtime`、`packages/renderer`、`packages/codegen`、根目录工程化、`docs/` |

目录还不存在就自己建，先在小群里说一声，避免两个人建出两套。

## 常见问题

**`pnpm install` 报 `ERR_PNPM_UNSUPPORTED_ENGINE` 或版本不对**
你的 Node 太老。`node -v` 必须是 22 以上；pnpm 必须是 11（`packageManager` 字段里锁了版本，corepack 会自动切）。

**`pnpm: command not found` / 提示 corepack**
`corepack enable && corepack prepare pnpm@11 --activate`。Windows 上要用新的终端窗口。

**提交时没有任何检查，直接过了**
钩子没装。在仓库根目录执行 `pnpm install`（会重跑 `prepare`），或 `pnpm exec husky`。确认 `git config core.hooksPath` 指向 `.husky/_`。

**端口被占用（5173 或 3000 起不来）**

```bash
netstat -ano | findstr :5173     # 找 PID
taskkill /PID <PID> /F
```

或者临时换端口：`pnpm --filter @lowcode/web dev -- --port 5174`。

**后端启动报数据库连不上**
第 1 周后端没接数据库，不需要 MySQL；`/api/health` 能返回就正常。第 2 周 D 会加 `apps/api/.env.example`，照着复制成 `.env` 再改密码。

**中文在终端里是乱码**
Windows 终端执行 `chcp 65001`，或把终端字体/编码设为 UTF-8。代码文件本身统一 UTF-8。

**Windows 上每次提交都提示换行符**
仓库里已有 `.gitattributes`（统一 LF）。本地再执行一次 `git config core.autocrlf false`。

**`git push` 提示没有权限**
让 E 把你加进仓库协作者（Settings → Collaborators），确认邀请邮件点过接受。

**依赖装得很慢 / 卡住**
国内网络可以先切源：

```bash
pnpm config set registry https://registry.npmmirror.com
```

装完想切回来：`pnpm config set registry https://registry.npmjs.org`。

**页面样式全乱、按钮是原生样式**
`apps/web/src/main.tsx` 里必须引入 `antd/dist/reset.css`，别删。
