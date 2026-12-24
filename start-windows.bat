@echo off
rem ============================================================
rem PflegERP - kompletter Start (Server + Desktop-Anwendung)
rem Doppelklick genuegt, kein Terminal noetig.
rem ============================================================
cd /d "%~dp0backend"
start "PflegERP Server" cmd /k node start.js

rem Auf Server warten (max. ca. 2 Minuten)
set "i=0"
:waitserver
curl -s http://localhost:3100/health >nul 2>&1
if not errorlevel 1 goto serverready
set /a i+=1
if %i% geq 40 (
  echo Server antwortet noch nicht. Du kannst den Login trotzdem versuchen.
  goto serverready
)
timeout /t 3 >nul
goto waitserver
:serverready

cd /d "%~dp0desktop"
if not exist node_modules (
  echo Einmalige Einrichtung der Desktop-App ^(dauert einen Moment^)...
  call npm install --no-audit --no-fund
)
call npm start
rem Desktop-App geschlossen -> lokalen Server ebenfalls beenden
taskkill /F /T /FI "WINDOWTITLE eq PflegERP Server" >nul 2>&1
echo PflegERP wurde beendet.
pause
