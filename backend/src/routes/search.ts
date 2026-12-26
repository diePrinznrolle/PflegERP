import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';

export const searchRouter = Router();

searchRouter.use(requireAuth);

searchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = res.locals.user as SessionUser;
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ residents: [], staff: [], tasks: [], documentation: [], invoices: [], attachments: [] });
      return;
    }
    const pattern = `%${q}%`;
    const isCustomer = user.role === 'KUNDE';
    const [residents, staff, tasks, documentation, invoices, attachments] = await Promise.all([
      isCustomer
        ? query(
            `SELECT id, first_name, last_name FROM residents
             WHERE id = $1 AND archived_at IS NULL
               AND (first_name ILIKE $2 OR last_name ILIKE $2 OR diagnosis ILIKE $2 OR notes ILIKE $2)`,
            [user.resident_id, pattern],
          )
        : query(
            `SELECT id, first_name, last_name FROM residents
             WHERE archived_at IS NULL
               AND (first_name ILIKE $1 OR last_name ILIKE $1 OR diagnosis ILIKE $1 OR notes ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query(
            `SELECT id, first_name, last_name FROM staff
             WHERE active = TRUE
               AND (first_name ILIKE $1 OR last_name ILIKE $1 OR position ILIKE $1 OR email ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query(
            `SELECT id, title FROM tasks
             WHERE title ILIKE $1 OR description ILIKE $1
             ORDER BY id DESC LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? query(
            `SELECT id, resident_id, title FROM documentation_entries
             WHERE resident_id = $1 AND (title ILIKE $2 OR content ILIKE $2)
             ORDER BY entry_date DESC LIMIT 10`,
            [user.resident_id, pattern],
          )
        : query(
            `SELECT id, resident_id, title FROM documentation_entries
             WHERE title ILIKE $1 OR content ILIKE $1
             ORDER BY entry_date DESC LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query(
            `SELECT i.id, i.invoice_number, i.resident_id, i.status
             FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
             WHERE i.invoice_number ILIKE $1 OR r.last_name ILIKE $1 OR r.first_name ILIKE $1
             ORDER BY i.issue_date DESC LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query(
            `SELECT id, resident_id, file_name FROM attachments
             WHERE file_name ILIKE $1 ORDER BY created_at DESC LIMIT 10`,
            [pattern],
          ),
    ]);
    res.json({ residents, staff, tasks, documentation, invoices, attachments });
  }),
);
