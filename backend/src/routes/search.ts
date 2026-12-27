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
    const empty = { residents: [], staff: [], tasks: [], documentation: [], invoices: [], attachments: [] };
    if (q.length < 2) {
      res.json(empty);
      return;
    }
    const pattern = `%${q}%`;
    const allowed = (permission: PermissionKey) => hasPermission(user, permission);
    const [residents, staff, tasks, documentation, invoices, attachments] = await Promise.all([
      allowed('residents')
        ? query(
            `SELECT id, first_name, last_name FROM residents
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
            `SELECT id, resident_id, title FROM documentation_entries
             WHERE title ILIKE $1 OR content ILIKE $1
             ORDER BY entry_date DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('invoices')
        ? query(
            `SELECT i.id, i.invoice_number, i.resident_id, i.status
             FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
             WHERE i.invoice_number ILIKE $1 OR r.last_name ILIKE $1 OR r.first_name ILIKE $1
             ORDER BY i.issue_date DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
      allowed('residents')
        ? query(
            `SELECT id, resident_id, file_name FROM attachments
             WHERE file_name ILIKE $1 ORDER BY created_at DESC LIMIT 10`,
            [pattern],
          )
        : Promise.resolve([]),
    ]);
    res.json({ residents, staff, tasks, documentation, invoices, attachments });
  }),
);
