import { Pool } from 'pg';
import { config } from './config';

export const pool = config.databaseUrl
  ? new Pool({ connectionString: config.databaseUrl })
  : new Pool();

pool.on('error', (error) => {
  console.error('Datenbankfehler:', error.message);
});

export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query(text, params);
  return result.rows as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
