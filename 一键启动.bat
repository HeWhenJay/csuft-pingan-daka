@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title CSUFT 平安打卡控制台 v2.0

cd /d "%~dp0"

set "NODE_BIN="
if exist "%~dp0.runtime\node\node.exe" set "NODE_BIN=%~dp0.runtime\node\node.exe"
if not defined NODE_BIN if exist "%~dp0.runtime\node\bin\node.exe" set "NODE_BIN=%~dp0.runtime\node\bin\node.exe"
if not defined NODE_BIN if exist "%~dp0runtime\node\node.exe" set "NODE_BIN=%~dp0runtime\node\node.exe"
if not defined NODE_BIN (
    where node >nul 2>nul
    if !errorlevel! equ 0 set "NODE_BIN=node"
)

if not defined NODE_BIN (
    echo.
    echo [错误] 未检测到 Node.js 环境！
    echo 请前往官网安装 Node.js 22 LTS：https://nodejs.org/
    echo 安装完成后重新双击本脚本即可。
    echo.
    pause
    exit /b 1
)

if not exist "%~dp0out\server.js" (
    echo [提示] 检测到尚未编译后端，正在执行 npm run build...
    call npm run build
    if !errorlevel! neq 0 (
        echo [错误] 后端编译失败，请先运行 npm install。
        pause
        exit /b 1
    )
)

set "PORT=3001"
echo.
echo ====================================================
echo   中南林业科技大学 · 平安打卡控制台 (v2.0.0)
echo   地址：http://127.0.0.1:%PORT%/
echo   提示：按 Ctrl+C 停止服务；开启 Windows 计划任务后
echo         关闭本窗口仍会按时自动打卡。
echo ====================================================
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:%PORT%/'; break } } catch {}; Start-Sleep -Milliseconds 300 }"

"%NODE_BIN%" "%~dp0out\server.js"

echo.
echo 服务已停止。如需后台自动打卡，请确保已在控制台中保存并启用 Windows 定时任务。
pause
