import { query } from './db';

export function pick(
  body: Record<string, unknown>,
  fields: string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    if (body[field] !== undefined) {
      result[field] = body[field] === '' ? null : body[field];
    }
  }
  return result;
}

export async function updateRow(
  table: string,
  id: number,
  data: Record<string, unknown>,
): Promise<boolean> {
  const entries = Object.entries(data);
  if (entries.length === 0) return true;
  const sets = entries.map(([key], index) => `${key} = $${index + 2}`).join(', ');
  const values = [id, ...entries.map(([, value]) => value)];
  const rows = await query(`UPDATE ${table} SET ${sets} WHERE id = $1 RETURNING id`, values);
  return rows.length > 0;
}
