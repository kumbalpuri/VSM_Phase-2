#!/usr/bin/env bash
set -e
echo "============================================================"
echo "  VSM Studio - Standalone Local PC App"
echo "  Constant Database File: Excel/VSM_Database.xlsx"
echo "============================================================"
if [ ! -d "node_modules" ]; then
  echo "First-time setup: installing packages..."
  npm install
fi
echo "Starting VSM Studio locally at http://localhost:3000 ..."
echo "All data is saved automatically to Excel/VSM_Database.xlsx"
echo "and reloaded automatically on every future run."
(sleep 2 && (open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null || true)) &
npm run dev
