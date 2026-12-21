@echo off
setlocal
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or newer from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Please update to Node.js 24 or newer first.
  pause
  exit /b 1
)
node "%~dp0setup.mjs" --windows-token "%~1" "%~2"
pause
