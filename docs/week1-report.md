# 第 1 周交付说明（E）

对照《低代码平台_第 1–2 周项目会》第 1 周任务表，E 那行是：

> 建 GitHub 仓库和 monorepo 目录，配 ESLint、Prettier、Husky、CI；建看板；汇总大家的竞品笔记
> 周五要交：仓库能拉取、CI 能跑；看板建好；竞品对比表

下面逐条对照，附验证方法。

## 一、交付物对照

| 会上要的            | 现在的状态                                                 | 在哪                                                              |
| ------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| monorepo 目录       | 完成，8 个 workspace 包                                    | `apps/web`、`apps/api`、`packages/*`                              |
| ESLint              | 完成，全仓库一份扁平配置                                   | `eslint.config.mjs`                                               |
| Prettier            | 完成，配 EditorConfig 与忽略清单                           | `.prettierrc.json`、`.editorconfig`                               |
| Husky               | 完成，提交时 lint + 格式化 + 校验提交信息                  | `.husky/pre-commit`、`.husky/commit-msg`、`commitlint.config.mjs` |
| CI                  | 完成，lint / typecheck / test / build，PR 另加提交信息校验 | `.github/workflows/ci.yml`                                        |
| 仓库能拉取、CI 能跑 | 本地等价链路已验证；**GitHub 上第一次运行要等推送后看**    | 见下节验证                                                        |
| 看板                | 42 条任务已拆好，建板步骤写成文档；**建板需要网页点几下**  | `docs/backlog/backlog.csv`、`docs/kanban-setup.md`                |
| 竞品对比表          | 完成，7 个产品横向对比 + 抄什么/不抄什么 + 来源            | `docs/competitor-analysis.md`                                     |
| 额外做了            | 组员上手指南、ADR、Issue/PR 模板、标签与里程碑脚本         | `docs/onboarding.md`、`docs/adr/`、`.github/`、`scripts/`         |

## 二、怎么验证（3 条命令）

在一台干净机器上：

```bash
git clone https://github.com/Sparxie521/low_code_platform.git && cd low_code_platform
pnpm install        # 应看到 prepare$ husky / Done
pnpm verify         # lint → typecheck → test → build，四步全绿
pnpm dev            # 5173 出页面，3000/api/health 返回 {"status":"ok"}
```

`pnpm verify` 的实际结果（本机，Node 24 / pnpm 11.28.5）：

- lint：0 error 0 warning
- typecheck：7 个 workspace 全部通过
- test：7 个 workspace 共 17 个用例通过（dsl-schema 2、expression 2、materials 3、renderer 1、codegen 2、web 6、server 1）
- build：5 个包 tsc 通过，web `vite build` 通过，server `tsc` 通过
- 联调：前端 `/api/health` 经 Vite 代理打到 NestJS，返回 `{"status":"ok","service":"lowcode-api",...}`

页面截图见 [assets/week1-web-shell.png](assets/week1-web-shell.png)。

## 三、做了什么（按文件看）

1. **monorepo 骨架**：`pnpm-workspace.yaml` + `packageManager` 锁 pnpm 11 + `engines` 锁 Node 22。8 个包各有独立的 `tsconfig.json` / `tsconfig.build.json` / `package.json`，互不干扰。
2. **统一质量门禁**：根目录一份 ESLint 扁平配置（含 React Hooks 规则、`no-console` 只放行 warn/error/info），Prettier 统一格式，`pnpm verify` 一条命令等于 CI。
3. **提交即检查**：husky 钩子 + lint-staged 只处理暂存文件（快），commitlint 强制 `<type>(<scope>): <中文简述>`，类型与 scope 的允许值写在 `commitlint.config.mjs`。
4. **CI**：两个 job。`quality` 跑四步；`commitlint` 只在 PR 上跑，用 `base.sha..head.sha` 校验本次 PR 的所有提交。带 `concurrency` 取消旧运行。
5. **工程细节**：`.gitattributes` 统一 LF（Windows 上不会因为换行把整个文件标成改动）；`allowBuilds` 白名单只放行 esbuild 和 @nestjs/core；`chunkSizeWarningLimit` 避免每周围观 600 kB 的警告。
6. **占位实现**：5 个包都有能跑的类型与函数骨架，`evaluate()`、`createRuntimeForm()`、`generate()` 现在会**明确抛错**而不是静默返回空值——避免有人以为功能已经做好了。
7. **看板基础**：42 条任务（W1 16 / W2 15 / W3 11）写在 CSV 里，`scripts/setup-github.ps1` 一键建标签、里程碑、Issue，可重复执行不重复建。
8. **竞品对比**：7 个产品，按"表单 / 流程 / 条件分支 / 会签 / 调试 / 导出 / 后端形态"七列对比，末尾给出"每条结论落到哪个任务、谁、哪周"。

## 四、还没做到、需要人点几下的

| 事项                 | 为什么不能全自动                   | 怎么办                                                                            |
| -------------------- | ---------------------------------- | --------------------------------------------------------------------------------- |
| GitHub 上第一次 CI   | 需要仓库已经推送、Actions 已启用   | 推送后看 Actions 页，第一次大概率因为 lockfile 或 pnpm 版本报错，按提示修一次即可 |
| GitHub Projects 看板 | 建板、加字段、配视图只能在网页上做 | 照 `docs/kanban-setup.md` 点 3 分钟                                               |
| 分支保护             | 私有仓库需要 GitHub Pro            | 要么改公开，要么靠约定 + CI 卡 PR                                                 |
| 竞品表的"未确认"格子 | 需要真的去试用产品                 | 已按 A–E 分好，下次例会补                                                         |

## 五、第 2 周 E 的任务（预告）

1. 和 B 一起定稿物料接口 `registerMaterial`，写 6 个基础组件（文本、多行、数字、下拉、日期、开关）
2. 6 个组件要能在 B 的画布上拖出来，也能在预览里填写
3. 配合打通第 2 周验收链路：拖 6 个组件 → 保存 → 刷新还在 → 流程画布 → 导出合法 JSON
4. 顺手把 Playwright 装起来（第 3 周要用）

## 六、风险

- **CI 首次运行**：pnpm 11 + Node 22 的组合 GitHub 上是支持的，但 lockfile 必须一起提上去，否则 `--frozen-lockfile` 会直接失败。
- **包之间不能 import**：第 1 周为避免 rootDir 报错，包是独立的；第 2 周 A 接 `dsl-schema` 时如果卡住，按 ADR 里的备选方案（tsup）改，别硬绕。
- **看板建太晚**：如果第 2 周例会前板还没建，任务就散在群里，周五验收时会发现"没人知道该干什么"。**这件事今天就能做，优先级最高。**
