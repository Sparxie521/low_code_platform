# 一键创建标签、里程碑和任务 Issue
#
# 用法（在仓库根目录）：
#   pwsh ./scripts/setup-github.ps1
#   pwsh ./scripts/setup-github.ps1 -Repo Sparxie521/lowcode-platform
#   pwsh ./scripts/setup-github.ps1 -ProjectNumber 1     # 顺手把 issue 加进看板
#
# 前置条件：安装 GitHub CLI 并登录
#   winget install --id GitHub.cli
#   gh auth login
#
# 说明：重复执行是安全的——已存在的标签会被更新，已存在的里程碑/Issue 会被跳过。

[CmdletBinding()]
param(
  [string] $Repo,
  [int] $ProjectNumber = 0
)

$ErrorActionPreference = 'Stop'
$Option = @('--repo', $Repo)

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw '未找到 gh CLI。请先执行：winget install --id GitHub.cli，然后 gh auth login'
}

gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  throw 'gh 未登录。请执行 gh auth login'
}

if (-not $Repo) {
  $Repo = (gh repo view --json nameWithOwner --jq '.nameWithOwner')
  $Option = @('--repo', $Repo)
}
Write-Host "目标仓库：$Repo" -ForegroundColor Cyan
$owner = $Repo.Split('/')[0]

# ---------- 1. 标签 ----------
$labels = [ordered]@{
  '任务'   = @('1D76DB', '可交付的工作项')
  '缺陷'   = @('D73A4A', '功能不对、报错、界面错位')
  '文档'   = @('0075CA', '文档、笔记、调研')
  '工程化' = @('5319E7', '仓库、CI、构建、依赖')
  'P0'     = @('B60205', '本周必须完成，否则阻塞别人')
  'P1'     = @('D93F0B', '本周应该完成')
  'P2'     = @('FBCA04', '有余力再做')
  'A'      = @('0E8A16', '成员 A：组长 / 架构')
  'B'      = @('1D76DB', '成员 B：前端 · 表单')
  'C'      = @('5319E7', '成员 C：前端 · 流程')
  'D'      = @('006B75', '成员 D：后端')
  'E'      = @('B60205', '成员 E：全栈 / 测试')
}
1..8 | ForEach-Object { $labels["W$_"] = @('C5DEF5', "第 $_ 周") }

Write-Host '== 创建 / 更新标签 ==' -ForegroundColor Cyan
foreach ($name in $labels.Keys) {
  $color, $desc = $labels[$name]
  gh label create $name --color $color --description $desc @Option --force | Out-Null
  Write-Host "  $name"
}

# ---------- 2. 里程碑 ----------
Write-Host '== 创建里程碑 ==' -ForegroundColor Cyan
$existing = @(gh api "repos/$Repo/milestones?state=all&per_page=100" --jq '.[].title')
foreach ($week in 1..8) {
  $title = "W$week"
  if ($existing -contains $title) {
    Write-Host "  $title（已存在，跳过）"
    continue
  }
  gh api "repos/$Repo/milestones" -f "title=$title" -f 'state=open' | Out-Null
  Write-Host "  $title"
}

# ---------- 3. Issue ----------
$csv = Join-Path $PSScriptRoot '..' 'docs' 'backlog' 'backlog.csv'
if (-not (Test-Path $csv)) { throw "找不到待办清单：$csv" }

$rows = Import-Csv -Path $csv -Encoding UTF8
Write-Host "== 创建 Issue（共 $($rows.Count) 条）==" -ForegroundColor Cyan

$openIssues = @(gh issue list --state all --limit 300 --json title --jq '.[].title')

foreach ($row in $rows) {
  $title = "[$($row.'周次')][$($row.'成员')] $($row.'标题')"
  if ($openIssues -contains $title) {
    Write-Host "  跳过（已存在）：$title"
    continue
  }

  $body = @"
### 验收标准

$($row.'验收标准')

---
- 编号：$($row.'编号')
- 成员：$($row.'成员')
- 优先级：$($row.'优先级')
- 由 `scripts/setup-github.ps1` 自动创建，可自由修改。
"@

  $issueLabels = @($row.'类型', $row.'优先级', $row.'成员', $row.'周次')
  $url = gh issue create --title $title --body $body --label ($issueLabels -join ',') --milestone $row.'周次' @Option
  Write-Host "  ✓ $title"

  if ($ProjectNumber -gt 0 -and $url) {
    gh project item-add $ProjectNumber --owner $owner --url $url.Trim() | Out-Null
  }
}

Write-Host ''
Write-Host '完成。下一步：' -ForegroundColor Green
Write-Host '  1. 打开仓库 Projects，新建看板（字段与视图见 docs/kanban-setup.md）'
Write-Host '  2. 把 main / dev 的分支保护或规则配置上（公开仓库免费，私有仓库需要 Pro）'
Write-Host '  3. 确认 Actions 里 CI 第一次跑绿'
