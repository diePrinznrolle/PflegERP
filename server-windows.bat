@echo off
rem ============================================================
rem PflegERP Server-Modus (zentraler Server)
rem vor dem Start DATABASE_URL in backend\.env eintragen
rem ============================================================
cd /d "%~dp0backend"
node start.js
pause
