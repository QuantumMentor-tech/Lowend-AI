@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Lowend AI Video

rem ---------------------------------------------------------------------------
rem  Double-click launcher for Lowend AI Video.
rem  Runs: dependency check -> build (when needed) -> Electron.
rem  Flags:  --fast   skip the build if artifacts already exist
rem          --check  stop after the checks (used by tests, opens no window)
rem ---------------------------------------------------------------------------

rem Some shells export this; without clearing it the Electron binary runs as
rem plain Node and the window never appears.
set "ELECTRON_RUN_AS_NODE="

set "FAST=0"
set "CHECK=0"
if /i "%~1"=="--fast" set "FAST=1"
if /i "%~1"=="--check" set "CHECK=1"

echo ==========================================
echo   Lowend AI Video
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :no_node
where npm >nul 2>nul
if errorlevel 1 goto :no_node

for /f "delims=" %%v in ('node -v') do echo   Node %%v
echo   Folder: "%CD%"
echo.

if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing dependencies - the first run downloads Electron and can take a few minutes...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :install_failed
)

rem npm 11+ can skip install scripts, leaving Electron without its binary.
if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron binary missing - fetching it...
  call node "node_modules\electron\install.js"
)

if not exist "dist-electron\main.cjs" set "FAST=0"
if not exist "dist\renderer\index.html" set "FAST=0"

if "%FAST%"=="0" (
  echo Building the app...
  call npm run build
  if errorlevel 1 goto :build_failed
  echo.
)

set "ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" goto :no_electron

if "%CHECK%"=="1" (
  echo Check OK: dependencies, build and Electron are all present.
  exit /b 0
)

echo Starting...
start "Lowend AI Video" "%ELECTRON%" "%~dp0."
rem Give Electron a moment to spawn before this console closes.
timeout /t 2 /nobreak >nul 2>nul
exit /b 0

:no_node
echo.
echo ERROR: Node.js was not found on PATH.
echo Install Node.js 22 or newer from https://nodejs.org, then run this file again.
goto :fail

:no_electron
echo.
echo ERROR: the Electron binary is missing after installing dependencies.
echo Try running these two commands in this folder:
echo     npm install
echo     node node_modules\electron\install.js
goto :fail

:install_failed
echo.
echo ERROR: npm install failed. Check your internet connection and try again.
goto :fail

:build_failed
echo.
echo ERROR: the build failed. Run "npm run build" to see the full output.
goto :fail

:fail
echo.
pause
exit /b 1
