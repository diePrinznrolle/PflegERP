#!/bin/sh
# PflegERP Server-Modus (zentraler Server)
# vor dem Start DATABASE_URL in backend/.env eintragen
cd "$(dirname "$0")/backend" || exit 1
node start.js
