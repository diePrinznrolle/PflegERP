import { pool, query, queryOne } from './db';
import { runMigrations } from './migrate';
import { hashPassword } from './security';

const DEFAULT_EMAIL = 'admin@pflegerp.local';
const DEFAULT_PASSWORD = 'Admin123!';

export async function seed(): Promise<void> {
  await runMigrations();
  const existing = await queryOne<Record<string, unknown>>(
    "SELECT id FROM users WHERE role IN ('GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE') LIMIT 1",
  );
  if (existing) {
    console.log('Es existieren bereits Benutzer – Seed wird übersprungen.');
    return;
  }
  const email = (process.env.SEED_ADMIN_EMAIL ?? DEFAULT_EMAIL).toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? DEFAULT_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME ?? 'Geschäftsführung';
  await query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'GESCHAEFTSFUEHRUNG')`,
    [name, email, hashPassword(password)],
  );
  console.log(`Administrator angelegt: ${email}`);
  if (!process.env.SEED_ADMIN_PASSWORD) {
    console.log('  Hinweis: Passwort nach der ersten Anmeldung in den Benutzereinstellungen ändern.');
  }
}

if (require.main === module) {
  seed()
    .catch((error) => {
      console.error('Seed fehlgeschlagen:', error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
