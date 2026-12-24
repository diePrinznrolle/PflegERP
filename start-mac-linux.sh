#!/bin/sh
# PflegERP - kompletter Start (Server + Desktop-Anwendung)
cd "$(dirname "$0")/backend" || exit 1
node start.js &
SERVER_PID=$!
cd ../desktop || exit 1
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
npm start
kill $SERVER_PID 2>/dev/null
