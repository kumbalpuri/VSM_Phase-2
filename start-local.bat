@echo off
title VSM Studio - Local Standalone App (Excel/VSM_Database.xlsx)
echo ============================================================
echo   VSM Studio - Standalone Local PC App
echo   Constant Database File: Excel\VSM_Database.xlsx
echo ============================================================
echo.
if not exist "node_modules" (
  echo First-time setup: installing packages...
  call npm install
)
echo Starting VSM Studio locally on http://localhost:3000 ...
echo All data is saved automatically to Excel\VSM_Database.xlsx
echo and reloaded automatically on every future run.
echo.
start "" http://localhost:3000
call npm run dev
pause
