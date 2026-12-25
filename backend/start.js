/*
 * PflegERP Server-Start
 * ---------------------
 * Zwei Modi:
 *
 * 1. Lokaler Modus (Standard, kein DATABASE_URL):
 *    Startet eine eingebettete PostgreSQL-Datenbank automatisch mit –
 *    keine Installation nötig. Für die Nutzung auf einem einzelnen PC.
 *
 * 2. Server-Modus (DATABASE_URL gesetzt, z. B. über backend/.env):
 *    Verwendet eine externe PostgreSQL-Datenbank. Für den zentralen
 *    Server-Betrieb, von dem aus mehrere Desktop-Clients zugreifen.
 *
 * Start: node start.js (oder start-windows.bat / server-windows.bat)
 * Beenden: Strg+C
 */
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { execSync } = require('node:child_process');

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(1000, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    const value = match[2].trim().replace(/^["']|["']$/g, '');
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}

loadEnvFile();

const API_PORT = Number(process.env.PFLEGERP_PORT || 3100);
const PG_PORT = Number(process.env.PFLEGERP_PG_PORT || 5433);
const DATA_DIR = process.env.PFLEGERP_DATA_DIR || path.join(__dirname, 'data', 'db');

function ensureSetup() {
  if (!fs.existsSync(path.join(__dirname, 'node_modules'))) {
    console.log('Einmalige Einrichtung: Installiere Abhängigkeiten ...');
    execSync('npm install --no-audit --no-fund', { cwd: __dirname, stdio: 'inherit' });
  }
  if (!fs.existsSync(path.join(__dirname, 'dist', 'index.js'))) {
    console.log('Einmalige Einrichtung: Kompiliere Backend ...');
    execSync('npm run build', { cwd: __dirname, stdio: 'inherit' });
  }
}

async function main() {
  ensureSetup();
  let pg = null;
  try {
    if (!process.env.DATABASE_URL) {
      const { default: EmbeddedPostgres } = await import('embedded-postgres');
      console.log('PflegERP Server wird gestartet (lokaler Modus mit eingebetteter Datenbank) ...');
      pg = new EmbeddedPostgres({
        databaseDir: DATA_DIR,
        user: 'pflegerp',
        password: 'pflegerp-local',
        port: PG_PORT,
        persistent: true,
        autoRehydrateSymlinks: true,
      });
      if (await portInUse(PG_PORT)) {
        throw new Error(`Datenbank-Port ${PG_PORT} ist bereits belegt. Ein anderer PflegERP-Server läuft möglicherweise.`);
      }
      const staleFiles = [path.join(DATA_DIR, 'postmaster.pid')];
      if (process.platform !== 'win32') {
        staleFiles.push(`/tmp/.s.PGSQL.${PG_PORT}`, `/tmp/.s.PGSQL.${PG_PORT}.lock`);
      }
      for (const file of staleFiles) {
        if (fs.existsSync(file)) {
          console.log(`Entferne veraltete Datenbank-Sperre nach erzwungenem Abbruch: ${file}`);
          fs.unlinkSync(file);
        }
      }
      if (!fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'))) {
        console.log('Ersteinrichtung der Datenbank (beim ersten Start kann das einen Moment dauern) ...');
        await pg.initialise();
      }
      await pg.start();
      try {
        await pg.createDatabase('pflegerp');
      } catch (error) {
        if (!String(error.message).includes('already exists')) throw error;
      }
      process.env.DATABASE_URL = `postgresql://pflegerp:pflegerp-local@127.0.0.1:${PG_PORT}/pflegerp`;
    } else {
      console.log('PflegERP Server wird gestartet (Server-Modus mit externer PostgreSQL-Datenbank) ...');
    }

    process.env.PFLEGERP_PORT = String(API_PORT);

    const { runMigrations } = require('./dist/migrate');
    const { seed } = require('./dist/seed');
    await runMigrations();
    await seed();

    let stopping = false;
    const shutdown = async () => {
      if (stopping) return;
      stopping = true;
      console.log('\nPflegERP wird beendet ...');
      setTimeout(() => process.exit(0), 5000).unref();
      try {
        const { pool } = require('./dist/db');
        await pool.end();
      } catch {
        // Pool bereits geschlossen
      }
      if (pg) {
        try {
          await pg.stop();
        } catch {
          // Datenbank bereits gestoppt
        }
      }
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('pflegerp:shutdown', shutdown);

    require('./dist/index.js');
    console.log(`PflegERP-Server läuft auf http://localhost:${API_PORT}`);
    console.log('Zum Beenden: Strg+C');
  } catch (error) {
    if (pg) {
      try {
        await pg.stop();
      } catch {
        // Datenbank bereits gestoppt
      }
    }
    throw error;
  }
}

main().catch((error) => {
  console.error('Start fehlgeschlagen:', error.message || error);
  process.exit(1);
});
