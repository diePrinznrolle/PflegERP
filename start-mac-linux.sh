#!/bin/sh
# PflegERP - Start (Desktop-Anwendung)
# Die App startet den Server selbst unsichtbar im Hintergrund
# und beendet ihn beim Schliessen. Es bleibt nur das Programmfenster.
cd "$(dirname "$0")/desktop" || exit 1
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
if [ ! -d ../backend/node_modules ]; then
  (cd ../backend && npm install --no-audit --no-fund)
fi
npm start
