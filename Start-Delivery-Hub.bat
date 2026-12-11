@echo off
title Delivery Hub Launcher
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo Khong tim thay Node.js. Vui long cai Node.js 22 tro len.
    pause
    exit /b 1
)
if not exist "node_modules\next\dist\bin\next" (
    echo Chua cai thu vien. Mo terminal tai thu muc nay va chay:
    echo npm ci --legacy-peer-deps
    pause
    exit /b 1
)

:: Kiem tra neu server cong 3000 da chay san
powershell -NoProfile -Command "if ((Test-NetConnection -ComputerName 127.0.0.1 -Port 3000 -WarningAction SilentlyContinue).TcpTestSucceeded) { exit 0 } else { exit 1 }"
if %errorlevel% equ 0 (
    start "" "http://localhost:3000"
    exit /b 0
)

echo Dang khoi dong Delivery Hub tai http://localhost:3000 ...
start "Delivery Hub Server" /min cmd /c "node scripts/start-local.cjs"

:: Cho server san sang roi mo trinh duyet
powershell -NoProfile -Command "for ($i=0; $i -lt 60; $i++) { Start-Sleep -Seconds 1; try { $null = Invoke-WebRequest -Uri 'http://127.0.0.1:3000' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop; Start-Process 'http://localhost:3000'; exit 0 } catch {} }; Write-Host 'Khong the khoi dong Delivery Hub. Kiem tra cua so server va thu lai.'; exit 1"
if errorlevel 1 pause
