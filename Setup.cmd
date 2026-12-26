@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || goto missing
where npm >nul 2>&1 || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" || goto missing
echo [1/3] Installing pinned dependencies...
if exist vendor\siwc-local\dist\index.js (
  call npm ci --omit=dev --ignore-scripts || goto failed
  echo [2/3] Preparing local assets...
  node prepare-assets.mjs || goto failed
) else (
  call npm ci --ignore-scripts || goto failed
  echo [2/3] Compiling source and assets...
  call npm run build || goto failed
)
echo [3/3] Obtaining and checking official Foxit SDK...
call npm run setup:sdk || goto failed
echo Setup completed. Run Start-Reader.cmd.
pause
exit /b 0
:missing
echo Please install Node.js 22 or newer from https://nodejs.org/en/download
:failed
echo Setup failed. See output above and README.md.
pause
exit /b 1
