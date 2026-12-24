/*
 * PflegERP lokaler Server-Start
 * -----------------------------
 * Startet mit einem einzigen Kommando:
 *   node start.js
 *
 * Ablauf (automatisch):
 *   1. Abhängigkeiten installieren (nur beim ersten Start)
 *   2. Backend kompilieren (nur beim ersten Start)
 *   3. PostgreSQL-Datenbank starten (eingebettet, keine Installation nötig)
 *   4. Datenbankschema und Admin-Benutzer einrichten
 *   5. PflegERP-Server starten (Standard: http://localhost:3100)
 *
 * Zum Beenden: Strg+C
 */
const path = require('node:path');
const fs = require('node:fs');
const { execSync } = require('node:child_process');

const API_PORT = Number(process.env.PFLEGERP_PORT || 3100);
const PG_PORT = Number(process.env.PFLEGERP_PG_PORT || 5433);
const DATA_DIR = path.join(__dirname, 'data', 'db');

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
  const EmbeddedPostgres = require('embedded-postgres').default;

  console.log('PflegERP Server wird gestartet ...');
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: 'pflegerp',
    password: 'pflegerp-local',
    port: PG_PORT,
    persistent: true,
    autoRehydrateSymlinks: true,
  });

  let pgStarted = false;
  try {
    if (!fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'))) {
      console.log('Ersteinrichtung der Datenbank (beim ersten Start kann das einen Moment dauern) ...');
      await pg.initialise();
    }
    await pg.start();
    pgStarted = true;
    try {
      await pg.createDatabase('pflegerp');
    } catch (error) {
      if (!String(error.message).includes('already exists')) throw error;
    }

    process.env.DATABASE_URL = `postgresql://pflegerp:pflegerp-local@127.0.0.1:${PG_PORT}/pflegerp`;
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
      try {
        await pg.stop();
      } catch {
        // Datenbank bereits gestoppt
      }
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    require('./dist/index.js');
    console.log(`PflegERP-Server läuft auf http://localhost:${API_PORT}`);
    console.log('Zum Beenden: Strg+C');
  } catch (error) {
    if (pgStarted) {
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
