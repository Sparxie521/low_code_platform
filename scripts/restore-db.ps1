param(
  [Parameter(Mandatory = $true)][string]$File,
  [string]$Container = 'lowcode-mysql',
  [string]$User = 'root',
  [string]$Password = '123456'
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $File)) { throw "备份文件不存在: $File" }

Write-Host "即将用 $File 覆盖数据库，请输入 YES 继续:"
$confirm = Read-Host
if ($confirm -ne 'YES') { Write-Host '已取消'; exit 1 }

Get-Content -Raw $File | docker exec -i $Container mysql -u$User -p$Password
if ($LASTEXITCODE -ne 0) { throw '恢复失败' }
Write-Host '恢复完成'
