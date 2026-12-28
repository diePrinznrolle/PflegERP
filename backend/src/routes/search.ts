import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';
import { hasPermission, PermissionKey } from '../permissions';

export const searchRouter = Router();

searchRouter.use(requireAuth);

searchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = res.locals.user as SessionUser;
    const q = String(req.query.q ?? '').trim();
    const empty = { customers: [], staff: [], tasks: [], documentation: [], invoices: [], attachments: [] };
    if (q.length < 2) {
      res.json(empty);
      return;
    }
    const pattern = `%${q}%`;
    const allowed = (permission: PermissionKey) => hasPermission(user, permission);
    const [customers, staff, tasks, documentation, invoices, attachments] = await Promise.all([
      allowed('customers')
        ? query(
            `SELECT id, first_name, last_name FROM customers
             WHERE archived_at IS NULL
               AND (first_name ILIKE $1 OR last_name ILIKE $1 OR diagnosis ILIKE $1 OR notes ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('staff')
        ? query(
            `SELECT id, first_name, last_name FROM staff
             WHERE active = TRUE
               AND (first_name ILIKE $1 OR last_name ILIKE $1 OR position ILIKE $1 OR email ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('tasks')
        ? query(
            `SELECT id, title FROM tasks
             WHERE title ILIKE $1 OR description ILIKE $1
             ORDER BY id DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('documentation')
        ? query(
            `SELECT id, customer_id, title FROM documentation_entries
             WHERE title ILIKE $1 OR content ILIKE $1
             ORDER BY entry_date DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('invoices')
        ? query(
            `SELECT i.id, i.invoice_number, i.customer_id, i.status
             FROM invoices i LEFT JOIN customers r ON r.id = i.customer_id
             WHERE i.invoice_number ILIKE $1 OR r.last_name ILIKE $1 OR r.first_name ILIKE $1
             ORDER BY i.issue_date DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('customers')
        ? query(
            `SELECT id, customer_id, file_name FROM attachments
             WHERE file_name ILIKE $1 ORDER BY created_at DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
    ]);
    res.json({ customers, staff, tasks, documentation, invoices, attachments });
  }),
);
