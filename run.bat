@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Lowend AI Video

rem ---------------------------------------------------------------------------
rem  Double-click launcher for Lowend AI Video.
rem
rem  Default   : dependency check -> notices check -> build -> Electron
rem  --fast    : skip the build when dist artifacts already exist
rem  --dev     : Vite + Electron hot reload (terminal stays open)
rem  --check   : dependency/build check only; opens no window
rem  --verify  : run typecheck, lint, tests, and build; opens no window
rem  --notices : regenerate resources\THIRD_PARTY_NOTICES.txt and exit
rem  --help    : this text
rem ---------------------------------------------------------------------------

rem Some shells export this; without clearing it the Electron binary runs as
rem plain Node and the window never appears.
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_ENABLE_LOGGING="

set "FAST=0"
set "DEV=0"
set "CHECK=0"
set "VERIFY=0"
set "NOTICES=0"

if /i "%~1"=="--fast" set "FAST=1"
if /i "%~1"=="--dev" set "DEV=1"
if /i "%~1"=="--check" set "CHECK=1"
if /i "%~1"=="--verify" set "VERIFY=1"
if /i "%~1"=="--notices" set "NOTICES=1"
if /i "%~1"=="--help" goto :help
if /i "%~1"=="-h" goto :help

echo ==========================================
echo   Lowend AI Video
echo ==========================================
echo.

if not exist "package.json" (
  echo ERROR: run.bat must stay in the project folder next to package.json.
  goto :fail
)

where node >nul 2>nul
if errorlevel 1 goto :no_node
where npm >nul 2>nul
if errorlevel 1 goto :no_node

for /f "delims=" %%v in ('node -v') do set "NODE_VERSION=%%v"
set "NODE_MAJOR=%NODE_VERSION:v=%"
for /f "tokens=1 delims=." %%a in ("%NODE_MAJOR%") do set "NODE_MAJOR=%%a"
if %NODE_MAJOR% LSS 22 goto :old_node

echo   Node %NODE_VERSION%
echo   Folder: "%CD%"
echo   Data root: "%LOCALAPPDATA%\Lowend AI Video" (or Setup Center's resolved path)
echo.

if not exist "node_modules" (
  echo Installing dependencies - first run downloads Electron and can take a few minutes...
  if exist "package-lock.json" (
    call npm ci --no-audit --no-fund
  ) else (
    call npm install --no-audit --no-fund
  )
  if errorlevel 1 goto :install_failed
) else (
  echo Dependencies already installed. Use "npm install" to update them.
)

rem npm 11+ can skip install scripts, leaving Electron without its binary.
if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron binary missing - fetching it...
  call node "node_modules\electron\install.js"
  if errorlevel 1 goto :install_failed
)

if "%NOTICES%"=="1" (
  echo Generating THIRD_PARTY_NOTICES.txt...
  call node scripts/generate-notices.mjs
  if errorlevel 1 goto :build_failed
  exit /b 0
)

if not exist "resources\THIRD_PARTY_NOTICES.txt" (
  if exist "scripts\generate-notices.mjs" (
    echo Generating resources\THIRD_PARTY_NOTICES.txt...
    call node scripts/generate-notices.mjs
  )
)

if "%VERIFY%"=="1" (
  echo Running full verification ^(typecheck, lint, test, build^)...
  call npm run verify
  if errorlevel 1 goto :verify_failed
  exit /b 0
)

if "%DEV%"=="1" (
  echo Starting development mode ^(Vite + Electron^)...
  echo Close this window to stop the dev server.
  call npm run dev
  if errorlevel 1 goto :dev_failed
  exit /b 0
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
  echo.
  echo Check OK: Node, dependencies, build and Electron are present.
  echo Data root: "%LOCALAPPDATA%\Lowend AI Video"
  exit /b 0
)

echo Starting...
start "Lowend AI Video" "%ELECTRON%" "%~dp0."
rem Give Electron a moment to spawn before this console closes.
timeout /t 2 /nobreak >nul 2>nul
exit /b 0

:help
echo Usage: run.bat [--fast] [--dev] [--check] [--verify] [--notices] [--help]
echo.
echo   --fast     Skip the build when dist artifacts already exist.
echo   --dev      Run Vite + Electron with hot reload.
echo   --check    Verify setup and exit without opening a window.
echo   --verify   Run typecheck, lint, tests, and build.
echo   --notices  Regenerate resources\THIRD_PARTY_NOTICES.txt and exit.
echo.
echo Data root default: "%LOCALAPPDATA%\Lowend AI Video"
echo Docs: README.md, docs\USER_GUIDE.md, docs\TROUBLESHOOTING.md
exit /b 0

:no_node
echo.
echo ERROR: Node.js was not found on PATH.
echo Install Node.js 22.5 or newer from https://nodejs.org, then run this file again.
goto :fail

:old_node
echo.
echo ERROR: Node.js %NODE_VERSION% is too old.
echo Lowend AI Video needs Node.js 22.5 or newer (Node 24+ recommended).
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
echo ERROR: dependency installation failed. Check your internet connection and try again.
goto :fail

:build_failed
echo.
echo ERROR: the build failed. Run "npm run build" to see the full output.
goto :fail

:verify_failed
echo.
echo ERROR: verification failed. Run "npm run verify" to see the full output.
goto :fail

:dev_failed
echo.
echo ERROR: development mode failed. Run "npm run dev" to see the full output.
goto :fail

:fail
echo.
pause
exit /b 1
