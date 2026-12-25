@echo off
rem ============================================================
rem PflegERP - Start (Desktop-Anwendung)
rem Die App startet den Server selbst unsichtbar im Hintergrund.
rem Nach dem Start bleibt nur das Programmfenster geoeffnet.
rem ============================================================
cd /d "%~dp0desktop"

rem Einmalige Einrichtung der Abhaengigkeiten (nur wenn noch nicht vorhanden)
if not exist node_modules (
  echo Einmalige Einrichtung der Desktop-App ^(dauert einen Moment^)...
  call npm install --no-audit --no-fund
)
if not exist ..\backend\node_modules (
  echo Einmalige Einrichtung des Servers ^(dauert einen Moment^)...
  pushd ..\backend
  call npm install --no-audit --no-fund
  popd
)

rem TypeScript kompilieren (kurz, danach wird das Fenster geschlossen)
call npm run build

rem Desktop-App als GUI-Programm starten - ohne zusaetzliches Terminalfenster.
rem Die App startet den Server selbst im Hintergrund und beendet ihn beim Schliessen.
start "" "%~dp0desktop\node_modules\electron\dist\electron.exe" "%~dp0desktop"
