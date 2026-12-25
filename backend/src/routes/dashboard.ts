import { Router } from 'express';
import { requireAuth } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [residents, staff, shiftsToday, openInvoices, openGoals, openTasks, overdueInvoices, recentDocumentation] =
      await Promise.all([
        query('SELECT COUNT(*) AS count FROM residents WHERE active = TRUE'),
        query('SELECT COUNT(*) AS count FROM staff WHERE active = TRUE'),
        query('SELECT COUNT(*) AS count FROM shifts WHERE shift_date = CURRENT_DATE'),
        query(
          `SELECT COUNT(*) AS count,
                  COALESCE(SUM(
                    COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0)
                    * (1 + i.tax_rate / 100)
                  ), 0) AS amount_open
           FROM invoices i WHERE status = 'OFFEN'`,
        ),
        query("SELECT COUNT(*) AS count FROM qm_goals WHERE status <> 'ERREICHT'"),
        query("SELECT COUNT(*) AS count FROM tasks WHERE status = 'OFFEN' AND due_date <= CURRENT_DATE"),
        query("SELECT COUNT(*) AS count FROM invoices WHERE status = 'OFFEN' AND due_date < CURRENT_DATE"),
        query(
          `SELECT d.id, d.title, d.entry_date, d.category, r.first_name, r.last_name, u.name AS author_name
           FROM documentation_entries d
           JOIN residents r ON r.id = d.resident_id
           LEFT JOIN users u ON u.id = d.author_user_id
           ORDER BY d.created_at DESC LIMIT 5`,
        ),
      ]);
    res.json({
      residents: residents[0],
      staff: staff[0],
      shiftsToday: shiftsToday[0],
      openInvoices: openInvoices[0],
      openGoals: openGoals[0],
      openTasks: openTasks[0],
      overdueInvoices: overdueInvoices[0],
      recentDocumentation,
    });
  }),
);
