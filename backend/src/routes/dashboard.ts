import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

function dayString(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function upcomingDays(value: unknown): number | null {
  if (!value) return null;
  const [, month, day] = dayString(value).split('-').map(Number);
  if (!month || !day) return null;
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let candidate = Date.UTC(now.getUTCFullYear(), month - 1, day);
  if (candidate < today) candidate = Date.UTC(now.getUTCFullYear() + 1, month - 1, day);
  return Math.round((candidate - today) / 86400000);
}

dashboardRouter.get(
  '/birthdays',
  asyncHandler(async (_req, res) => {
    const [residents, staff] = await Promise.all([
      query<Record<string, any>>('SELECT first_name, last_name, birth_date FROM residents WHERE archived_at IS NULL AND birth_date IS NOT NULL'),
      query<Record<string, any>>('SELECT first_name, last_name, hire_date FROM staff WHERE active = TRUE AND hire_date IS NOT NULL'),
    ]);
    const entries = [
      ...residents.map((row) => ({
        type: 'Geburtstag',
        name: `${row.last_name}, ${row.first_name}`,
        days: upcomingDays(row.birth_date),
      })),
      ...staff.map((row) => ({
        type: 'Jubiläum',
        name: `${row.last_name}, ${row.first_name}`,
        days: upcomingDays(row.hire_date),
      })),
    ]
      .filter((entry) => entry.days !== null && entry.days <= 30)
      .sort((a, b) => Number(a.days) - Number(b.days));
    res.json(entries);
  }),
);

dashboardRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const user = res.locals.user as SessionUser;
    const isManagement = user.role === 'GESCHAEFTSFUEHRUNG';
    const [residents, staff, shiftsToday, openGoals, openTasks, recentDocumentation, openInvoices, overdueInvoices] =
      await Promise.all([
        query('SELECT COUNT(*) AS count FROM residents WHERE active = TRUE'),
        query('SELECT COUNT(*) AS count FROM staff WHERE active = TRUE'),
        query('SELECT COUNT(*) AS count FROM shifts WHERE shift_date = CURRENT_DATE'),
        query("SELECT COUNT(*) AS count FROM qm_goals WHERE status <> 'ERREICHT'"),
        query("SELECT COUNT(*) AS count FROM tasks WHERE status = 'OFFEN' AND due_date <= CURRENT_DATE"),
        query(
          `SELECT d.id, d.title, d.entry_date, d.category, r.first_name, r.last_name, u.name AS author_name
           FROM documentation_entries d
           JOIN residents r ON r.id = d.resident_id
           LEFT JOIN users u ON u.id = d.author_user_id
           ORDER BY d.created_at DESC LIMIT 5`,
        ),
        isManagement
          ? query(
              `SELECT COUNT(*) AS count,
                      COALESCE(SUM(
                        COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0)
                        * (1 + i.tax_rate / 100)
                      ), 0) AS amount_open
               FROM invoices i WHERE status = 'OFFEN'`,
            )
          : Promise.resolve([]),
        isManagement
          ? query("SELECT COUNT(*) AS count FROM invoices WHERE status = 'OFFEN' AND due_date < CURRENT_DATE")
          : Promise.resolve([]),
      ]);
    res.json({
      residents: residents[0],
      staff: staff[0],
      shiftsToday: shiftsToday[0],
      openGoals: openGoals[0],
      openTasks: openTasks[0],
      recentDocumentation,
      ...(isManagement
        ? { openInvoices: openInvoices[0], overdueInvoices: overdueInvoices[0] }
        : {}),
    });
  }),
);
