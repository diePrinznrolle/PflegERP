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
      res.json({ residents: [], staff: [], tasks: [], documentation: [] });
      return;
    }
    const pattern = `%${q}%`;
    const isCustomer = user.role === 'KUNDE';
    const [residents, staff, tasks, documentation] = await Promise.all([
      isCustomer
        ? query(
            `SELECT id, first_name, last_name FROM residents
             WHERE id = $1 AND archived_at IS NULL AND (first_name ILIKE $2 OR last_name ILIKE $2)`,
            [user.resident_id, pattern],
          )
        : query(
            `SELECT id, first_name, last_name FROM residents
             WHERE archived_at IS NULL AND (first_name ILIKE $1 OR last_name ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query(
            `SELECT id, first_name, last_name FROM staff
             WHERE active = TRUE AND (first_name ILIKE $1 OR last_name ILIKE $1)
             ORDER BY last_name, first_name LIMIT 10`,
            [pattern],
          ),
      isCustomer
        ? Promise.resolve([])
        : query('SELECT id, title FROM tasks WHERE title ILIKE $1 ORDER BY id DESC LIMIT 10', [pattern]),
      isCustomer
        ? query(
            `SELECT id, resident_id, title FROM documentation_entries
             WHERE resident_id = $1 AND title ILIKE $2 ORDER BY entry_date DESC LIMIT 10`,
            [user.resident_id, pattern],
          )
        : query(
            `SELECT id, resident_id, title FROM documentation_entries
             WHERE title ILIKE $1 ORDER BY entry_date DESC LIMIT 10`,
            [pattern],
          ),
    ]);
    res.json({ residents, staff, tasks, documentation });
  }),
);
