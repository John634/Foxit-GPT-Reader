@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" || goto missing
if not exist node_modules\openai\package.json goto missing
if not exist vendor\siwc-local\dist\index.js goto missing
if not exist public\foxit.umd.min.js goto missing
if not exist public\markdown-it.min.js goto missing
if not exist public\math\katex.min.js goto missing
echo Keep this window open. Press Ctrl+C to stop the local service.
node server.mjs
if errorlevel 1 pause
exit /b
:missing
echo Please run Setup.cmd first. Node.js 22+ is required.
pause
exit /b 1
