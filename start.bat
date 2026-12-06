@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo [agy.studio] Node.js 18+ is required: https://nodejs.org
  pause
  exit /b 1
)
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node.exe' -ArgumentList 'server.js','--open' -WorkingDirectory '%CD%' -WindowStyle Hidden"
