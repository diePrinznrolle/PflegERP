import { Router } from 'express';
import { requireAuth } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

const AMOUNT_GROSS = `COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100)`;

reportsRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [openInvoices, documentationByCategory, documentationThisMonth, shiftsThisMonth, invoicesByStatus] =
      await Promise.all([
        query(
          `SELECT i.id, i.invoice_number, i.due_date, i.status,
                  r.first_name AS resident_first_name, r.last_name AS resident_last_name,
                  ${AMOUNT_GROSS} AS amount_gross
           FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
           WHERE i.status = 'OFFEN'
           ORDER BY i.due_date`,
        ),
        query('SELECT category, COUNT(*) AS count FROM documentation_entries GROUP BY category ORDER BY count DESC'),
        query("SELECT COUNT(*) AS count FROM documentation_entries WHERE entry_date >= date_trunc('month', CURRENT_DATE)"),
        query(
          `SELECT p.first_name, p.last_name, COUNT(*) AS count
           FROM shifts s JOIN staff p ON p.id = s.staff_id
           WHERE s.shift_date >= date_trunc('month', CURRENT_DATE)
           GROUP BY p.id, p.first_name, p.last_name
           ORDER BY count DESC`,
        ),
        query('SELECT status, COUNT(*) AS count FROM invoices GROUP BY status'),
      ]);
    res.json({
      openInvoices,
      documentationByCategory,
      documentationThisMonth: documentationThisMonth[0],
      shiftsThisMonth,
      invoicesByStatus,
    });
  }),
);
