@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo 正在停止服务（3000 / 3001 / 5173 / 5174 / 5175）……
set /a killed=0

for %%P in (3000 3001 5173 5174 5175) do (
  for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
    taskkill /PID %%A /F >nul 2>nul
    if not errorlevel 1 (
      echo   已结束端口 %%P 上的进程 PID %%A
      set /a killed+=1
    )
  )
)

taskkill /FI "WINDOWTITLE eq lowcode-dev*" /T /F >nul 2>nul

if !killed!==0 (
  echo   没有发现正在监听的服务，可能已经停了。
) else (
  echo   共结束 !killed! 个进程。
)
echo.
ping -n 4 127.0.0.1 >nul
exit /b 0
