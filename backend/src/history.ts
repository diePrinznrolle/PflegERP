import type { SessionUser } from './auth';
import { query } from './db';

export async function logCustomerHistory(
  customerId: number,
  action: string,
  details: string,
  user: SessionUser,
): Promise<void> {
  await query(
    `INSERT INTO customer_history (customer_id, user_id, user_name, action, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [customerId, user.id, user.name, action, details],
  );
}
