import type { SessionUser } from './auth';
import { query } from './db';

export async function logResidentHistory(
  residentId: number,
  action: string,
  details: string,
  user: SessionUser,
): Promise<void> {
  await query(
    `INSERT INTO resident_history (resident_id, user_id, user_name, action, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [residentId, user.id, user.name, action, details],
  );
}
