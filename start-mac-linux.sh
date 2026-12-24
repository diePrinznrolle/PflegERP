#!/bin/sh
# PflegERP Server starten (macOS / Linux)
cd "$(dirname "$0")/backend" || exit 1
node start.js
