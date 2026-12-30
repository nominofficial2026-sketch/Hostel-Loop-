@echo off
rem Double-click to start Hostel Loop on this computer. Keep this window open while it is used.
title Hostel Loop
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Hostel Loop needs Node.js. Its page opens now: install it, then double-click this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
if not exist node_modules (
  echo First time only: getting the parts. This takes a few minutes...
  call npm ci --no-audit --no-fund
  if errorlevel 1 ( echo Something stopped it. Check the internet and try again. & pause & exit /b 1 )
)
call npm run -s app
pause
