# 协作约定

目标很简单：**任何人 clone 下来都能跑，任何一次合并都不会把别人的代码搞坏。** 下面这些规则都是为了这个目标，不是为了形式。

## 1. 分支

| 分支                           | 用途                                                  | 谁能推     |
| ------------------------------ | ----------------------------------------------------- | ---------- |
| `main`                         | 能演示的稳定版本。只接受来自 PR 的合并                | 不许直接推 |
| `dev`                          | 日常集成。各功能分支先合到这里，周五演示前再进 `main` | 不许直接推 |
| `feat/<scope>-<简述>`          | 新功能                                                | 分支作者   |
| `fix/<scope>-<简述>`           | 修缺陷                                                | 分支作者   |
| `docs/<简述>` / `chore/<简述>` | 文档、工程化改动                                      | 分支作者   |

```bash
git switch dev
git pull
git switch -c feat/materials-date-picker
# 写代码……
git add -A
git commit -m "feat(materials): 增加日期选择器物料"
git push -u origin feat/materials-date-picker
```

周五要演示的东西，周四晚上前合进 `dev`；演示当天只做合并和修小问题，不写新功能。

### 合并硬规则（2026-11 补，之前踩过坑）

1. **PR 的目标分支写 `dev`**，不要开向 `main`。`main` 只在周五演示通过后由 `dev` 合入。
2. **Checks 不全绿不点 Merge**。仓库是私有的，GitHub Free 没有分支保护，这条只能靠人守；点 Merge 前看一眼 PR 页面底部的检查结果。
3. **用 Squash and merge**，一个 PR 在 `dev` 上只留一个提交。
4. **`dev` 只向前快进到 `main`，不要反向**。周五演示通过后：

   ```bash
   git switch main && git pull
   git merge --ff-only dev && git push
   ```

   万一又出现"有人直接合到 `main`"（之前发生过一次），**马上把 `dev` 追平**，别让两条线继续分叉：

   ```bash
   git switch dev && git pull
   git merge --ff-only origin/main && git push
   ```

5. 分支合并后删掉远端分支，避免下次有人从旧分支接着写。

## 2. 提交信息

格式：`<type>(<scope>): <中文简述>`，不超过 100 字。

| type       | 什么时候用             |
| ---------- | ---------------------- |
| `feat`     | 新增功能               |
| `fix`      | 修缺陷                 |
| `docs`     | 只改文档               |
| `refactor` | 重构，行为不变         |
| `test`     | 加测试                 |
| `style`    | 只改格式（空格、分号） |
| `perf`     | 性能优化               |
| `build`    | 构建、依赖             |
| `ci`       | CI 配置                |
| `chore`    | 杂项                   |
| `revert`   | 回滚                   |

`scope` 用目录名：`web` `api` `flow` `dsl` `expr` `materials` `renderer` `codegen` `repo` `ci` `docs` `deps`。

```text
feat(renderer): 支持 visibleWhen 字段联动
fix(dsl): 修正 select 选项为空时的校验报错
docs(docs): 补充看板字段说明
```

不要写：`update`、`修改一下`、`fix bug`、`最终版`。一周后没人知道那是什么。

## 3. PR

1. 本地先跑 `pnpm verify`（等于 CI 的四步），绿了再提
2. PR 标题和提交信息同规范；描述里写清「做了什么 / 怎么自测 / 看哪里」
3. 关联看板任务：描述里写 `Closes #12`
4. 至少 1 人评审；评审人只看「逻辑对不对、边界有没有考虑、有没有偷偷改别人目录」
5. 用 **Squash and merge** 合并，保持 `main` 历史一条功能一个提交
6. 合并后删掉远端分支

评审不是走过场：看不懂的地方直接问，不要「看着差不多就 approve」。

## 4. 代码风格

- 格式交给 Prettier，lint 交给 ESLint，**不要在 PR 里讨论缩进和引号**
- 提交时 husky 会自动对暂存文件跑 `eslint --fix` + `prettier`，有错就改，不要用 `--no-verify` 绕过
- 本地 IDE 建议装 ESLint / Prettier 插件（`.vscode/extensions.json` 里已经列好）
- 类型不要写 `any`；确实要逃逸时加一行注释说明原因
- 组件、函数写「为什么」，不写「是什么」——代码本身已经说明是什么了

## 5. 目录归属

| 目录                    | 负责人     | 别人可以做什么             |
| ----------------------- | ---------- | -------------------------- |
| `apps/web/src/designer` | B          | 提 issue、提 PR 前先说一声 |
| `apps/web/src/flow`     | C          | 同上                       |
| `apps/web/src/runtime`  | E          | 同上                       |
| `apps/api`              | D          | 同上                       |
| `packages/dsl-schema`   | A          | **只能 A 改**，见下一条    |
| `packages/*`（其余）    | 对应负责人 | 提 PR 需该目录负责人评审   |
| 根目录工程化配置        | E          | 改之前群里说一声           |

## 6. 改 DSL 的流程

DSL 是各模块之间的合同，改它等于改所有人的代码，所以：

1. 第 2 周 Schema v1 定稿后，任何字段增删改**先在群里说**
2. A 确认后，由 A 改 `packages/dsl-schema`（类型 + JSON Schema 一起改）
3. 升 `DSL_SCHEMA_VERSION`，并在 PR 里写清「谁需要跟着改」
4. 其他人的 PR 等 A 的包合进 `dev` 之后再改

自己偷偷改 Schema 让自己的模块跑通，是这类项目最容易踩的坑。

## 7. 节奏与卡点

- 每周一次例会：先演示上周成果，再定下周任务（不超过 1 小时）
- 任务都进 GitHub Projects 看板，状态：待办 → 进行中 → 评审中 → 已完成
- **卡住超过半天就在群里说**，别自己扛到例会；说清「想做什么、试了什么、报什么错」
- 例会前一天把要演示的东西合进 `dev`，别在会前 10 分钟合并

## 8. 不要做的事

- 直接往 `main` 推代码
- 提交 `node_modules/`、`dist/`、`.env`
- 用 `--no-verify` 跳过钩子
- 一次 PR 改 20 个文件、跨 3 个模块
- 把别人的分支 `rebase` 后强推（要改自己的分支就改自己的）
- 在代码里写死本机路径、密钥、数据库密码
