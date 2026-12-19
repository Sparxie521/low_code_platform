# 表单与数据库后端整合

日期：2026-12-19

## 合入范围

- `feature/form-new`：`apps/form-designer`，14 种物料、容器、源码编辑、联动、计算、IndexedDB、本地历史与离线队列。
- `feature/backend`：`apps/server`，Prisma/MySQL、锁、版本、发布快照、幂等、审批、转交代理、基础数据、归档与 React 工程导出。
- 同时保留 dev 新提交 `dbc1eab`：主设计器组件搜索、字段复制、表单设置、DSL 下载导入与窄屏适配。
- 合并保留两条分支的提交历史。修复 `.gitignore`、工作区依赖锁文件冲突，以及 TypeScript 6 构建目录问题。

## 页面与服务

| 入口                                       | 服务及数据                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| 主平台 `5173` 原设计器、流程、模板、运行页 | 原 `apps/api:3000`，JSON 演示数据                                         |
| 主平台 → 新版表单 → 表单设计器             | `apps/form-designer:5175`，本地草稿与 MySQL 表单                          |
| 新版表单 → 流程设计器                      | `apps/flow-designer:5174`，自动接收字段、表单及所选身份，发布到数据库后端 |
| 新版表单 → 应用运行                        | 按发布快照填报、发起、待办审批、实例详情及 React 工程下载                 |
| 数据库 API                                 | `apps/server:3001`，`/health`、`/api-docs`                                |

浏览器通过同源 `/form-designer/`、`/flow-designer/`、`/platform-api/` 路径访问新版，已移除表单应用对队友内网 IP 的依赖。新流程草稿和配置使用独立键，避免覆盖原示例流程配置。旧示例入口的结果不会被当作数据库版结果。

## 数据库配置

`apps/server/.env.example` 提供连接示例。复制为 `.env` 后设置实际连接字符串；运行 API、种子脚本和 Prisma 命令都会读取它。`DATABASE_URL` 环境变量优先于文件内容。

```powershell
pnpm install --frozen-lockfile
pnpm --filter @lowcode/server db:migrate
pnpm --filter @lowcode/server db:seed
pnpm dev
```

已有库先运行 `pnpm --filter @lowcode/server exec prisma migrate status --config prisma7.config.ts`，并备份。
如果历史上使用 `db push` 改过表结构，禁止直接重置或强制执行迁移。对照 `scripts/apply-local-schema.sql` 与实际列、索引、约束，补齐后再登记迁移状态。整合测试使用独立 MySQL 实例和空库，没有修改已有 MySQL 服务或原业务库。

## 自动检查

`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 检查整个工作区。新增数据库整合测试以 `INTEGRATION_E2E=1` 启用，覆盖主入口保存回读、手机预览、表单桥接、发布、导出、刚发布应用填报与审批，以及重复发起幂等。

```powershell
$env:INTEGRATION_E2E='1'
pnpm --filter @lowcode/web test:e2e
```

执行前迁移并初始化专用测试库，构建数据库后端。GitHub Actions 的独立整合任务会启动 MySQL 8 服务运行这些步骤。

## 容器入口

`docker compose up --build` 提供主站 `http://localhost:8080`。前端镜像包含三个前端构建；数据库后端与原演示后端分别运行，反向代理保持与开发环境相同的路径。容器持久化 MySQL 和演示 JSON 文件。

本机未安装 Docker，本轮未执行容器镜像构建。数据库版已用本机 MySQL 8 和 Node 24 实际运行验证。

## 当前限制

代码合入不代表原测试计划的全部要求均已满足。身份选择仍为演示方式；旧运行页继续使用设备借用示例。完整性能压测、真人易用性、全部字段权限及其他原失败项需要按新提交重新检查，不能沿用旧提交的通过结论。
