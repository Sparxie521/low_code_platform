param(
  [string]$Container = 'lowcode-mysql',
  [string]$User = 'root',
  [string]$Password = '123456',
  [string]$Database = 'lowcode_dev',
  [string]$OutputDir = 'backups'
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $OutputDir)) { New-Item -ItemType Directory -Path $OutputDir | Out-Null }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path $OutputDir "$Database-$stamp.sql"

# --single-transaction 保证 InnoDB 备份一致性；--routines/--triggers 保留对象
docker exec $Container mysqldump -u$User -p$Password --single-transaction --routines --triggers --databases $Database |
  Out-File -Encoding utf8 $file

if ($LASTEXITCODE -ne 0) { throw "mysqldump 失败，请确认容器 $Container 正在运行" }
Write-Host "备份完成: $file"
