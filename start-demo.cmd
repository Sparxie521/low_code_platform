@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ==========================================
echo  低代码表单与流程设计器 - 一键启动
echo  web 5173 / demo-api 3000 / server 3001 / flow 5174 / form 5175
echo ==========================================
echo.
echo 数据库版请先配置 apps/server/.env，并执行 db:migrate 和 db:seed。
echo 具体步骤见 docs/integration.md。

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [错误] 没找到 pnpm。先装一次：
  echo        npm i -g pnpm@11
  echo.
  pause
  exit /b 1
)

if not exist "apps\server\.env" if not defined DATABASE_URL (
  echo [提示] 没找到 apps\server\.env 或 DATABASE_URL，数据库版后端 3001 可能起不来。
  echo        先执行：copy apps\server\.env.example apps\server\.env 并填写连接串，
  echo        再执行 pnpm --filter @lowcode/server db:migrate 和 db:seed。
  echo        演示后端 3000 与主平台 5173 不受影响，可继续。
  echo.
)

if not exist "node_modules" (
  echo 首次运行，正在安装依赖（可能要 1-2 分钟）……
  call pnpm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，看看上面报的错。
    pause
    exit /b 1
  )
)

echo 正在打开服务窗口（关掉它 = 停止服务）……
start "lowcode-dev" /D "%~dp0" cmd /k "title lowcode-dev && pnpm dev"

echo 等待前端就绪（最多 60 秒）……
set /a tries=0
:wait
set /a tries+=1
ping -n 3 127.0.0.1 >nul
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:5173/).StatusCode | Out-Null; exit 0 } catch { exit 1 }" >nul 2>nul
if not errorlevel 1 goto ready
if !tries! lss 30 goto wait

echo [警告] 60 秒内前端没起来，看看服务窗口里的报错。
echo        也可能是端口被占用，双击 stop-demo.cmd 清理后再试。
pause
exit /b 1

:ready
echo 服务已就绪，正在打开浏览器……
start "" "http://127.0.0.1:5173/"
echo.
echo 演示页：
echo   主平台（设计器 / 新版表单 / 流程 / 预览 / DSL / 模板 / 运行页） ->  http://127.0.0.1:5173
echo   流程设计器（独立入口）                                           ->  http://127.0.0.1:5174
echo   新版表单设计器（独立入口）                                       ->  http://127.0.0.1:5175/form-designer/
echo   演示后端 API（JSON，/api）                                       ->  http://127.0.0.1:3000/api/health
echo   数据库后端 API（MySQL，/platform-api）                           ->  http://127.0.0.1:3001/health
echo   数据库 API 文档                                                  ->  http://127.0.0.1:3001/api-docs
echo.
echo 停止服务：双击 stop-demo.cmd，或关掉 "lowcode-dev" 窗口。
ping -n 6 127.0.0.1 >nul
exit /b 0
