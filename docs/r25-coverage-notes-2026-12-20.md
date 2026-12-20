# R25 覆盖率与易用性进展（2026-12-20 晚）

对应复测稿 **R25（P2）**：部分模块行覆盖率不足、真人易用性未测。本轮只做能自动化的部分，真人项仍需组织三名首次使用者。

## 本轮补充的测试

| 模块                                              | 新增     | 说明                                                                                                                                                                                                                                                                         |
| ------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/server/src/publish/history.service.spec.ts` | +7 tests | 覆盖 R10 六自然月归档：cutoff 计算（2026-12-20T06:00Z → 2026-06-20T06:00Z，而非 180 天的 06-23）、`2026-06-01T10:00Z` 记录在 `2026-12-01T09:59:59Z` 不到期、expired/all scope、分页夹取、archiveExpired 只动非 RUNNING 且写审计、detail 的 expired/retentionMonths/任务/版本 |
| `apps/web/src/templates/templateMapping.test.ts`  | +5 tests | 覆盖 R17 模板 ↔ 设计器字段映射：请假/报销模板规则（`days > 3`、`amount >= 5000` → required）、computed/readOnly、round-trip（show/hide/readonly 可逆）、嵌套 group 展开                                                                                                      |
| `apps/web/e2e/integration.spec.ts`                | +2 E2E   | R17（新手引导/帮助/三模板/自定义模板）、R18（系统管理 用户/部门/代理授权）                                                                                                                                                                                                   |

同时把 `TemplatesHelpTab.tsx` 里的纯函数拆到 `apps/web/src/templates/templateMapping.ts`，单测直接覆盖。

## 覆盖率（`pnpm --filter @lowcode/server test:cov`，vitest v8 coverage）

| 范围        | 复测稿原值（ed0aca5） | 现在（e4590b7 + 本轮）                                    |
| ----------- | --------------------- | --------------------------------------------------------- |
| server 全部 | 行 81.02%             | **行 90.93%**（stmts 89.66 / branch 77.70 / funcs 89.31） |
| engine      | 92.78%                | **93.54%**（engine.service 95.80%）                       |
| publish     | 56.70%                | **100%**（publish.service + history.service）             |
| codegen     | —                     | 84.97%                                                    |
| accounts    | —                     | 96.03%                                                    |
| forms       | —                     | 92.52%（forms.service 100%）                              |
| 单测数量    | 288（作者 PR 时）     | **308**（17 个测试文件）                                  |

说明：以上为 `@vitest/coverage-v8` 的「已加载源码」口径；`src/prisma/prisma.service.ts`（16.66%）为 Prisma 连接封装，未单测。seed / main.ts 等入口不在单测范围。

## 尚未达标 / 需人工

- **web 行覆盖率**：复测稿原值 14.78%。本轮 `@lowcode/web` 单测 9 文件 **70 tests**（原 65），新增模板映射 5 条；但 web workspace 未装 coverage provider，无法给出同口径新数值，预计仍明显低于 70%。
- **旧 `apps/api`（JSON 演示后端）**：63.71%，本轮未动（仅保留「演示后端」开关用途）。
- **统一表单 / 独立流程的独立单测覆盖报告**：仍未单独出具（统一表单由 form-designer 包承载，当前无 vitest 配置；独立流程由 e2e 覆盖）。
- **NFT-07 真人易用性（R25 主项）**：需要三名首次使用者各 30 分钟独立操作并计时，无法由脚本替代，仍为未测。

## 复跑命令

```powershell
pnpm --filter @lowcode/server test:cov      # 308 tests + 覆盖率表
pnpm --filter @lowcode/web test            # 70 tests（9 files）
$env:INTEGRATION_E2E='1'; pnpm --filter @lowcode/web exec playwright test e2e/integration.spec.ts   # 11 passed
```
