@echo off
rem PflegERP Server starten (Windows - Doppelklick oder per Kommando)
cd /d "%~dp0backend"
node start.js
pause
