# 本地跑一遍 CI 的检查，提交 PR 前请先过一遍
# 用法：pwsh ./scripts/verify.ps1
#       pwsh ./scripts/verify.ps1 -SkipBuild

[CmdletBinding()]
param(
  [switch] $SkipBuild
)

$ErrorActionPreference = 'Stop'
$steps = [ordered]@{
  'lint'      = 'pnpm lint'
  'typecheck' = 'pnpm typecheck'
  'test'      = 'pnpm test'
}
if (-not $SkipBuild) { $steps['build'] = 'pnpm build' }

$failed = @()
foreach ($name in $steps.Keys) {
  Write-Host "==> $name" -ForegroundColor Cyan
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  Invoke-Expression $steps[$name]
  $sw.Stop()
  if ($LASTEXITCODE -ne 0) {
    Write-Host "    ✗ $name 失败（$([int]$sw.Elapsed.TotalSeconds)s）" -ForegroundColor Red
    $failed += $name
  }
  else {
    Write-Host "    ✓ $name 通过（$([int]$sw.Elapsed.TotalSeconds)s）" -ForegroundColor Green
  }
}

if ($failed.Count -gt 0) {
  Write-Host ''
  Write-Host "失败的步骤：$($failed -join ', ')" -ForegroundColor Red
  exit 1
}

Write-Host ''
Write-Host '全部通过，可以提 PR。' -ForegroundColor Green
