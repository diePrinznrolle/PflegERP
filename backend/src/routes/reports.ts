import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';
import { printLayout, tableHtml } from '../print';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

const AMOUNT_GROSS = `COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100)`;

reportsRouter.get(
  '/weekly',
  asyncHandler(async (_req, res) => {
    const start = new Date();
    const weekday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - weekday);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const pad = (value: number): string => String(value).padStart(2, '0');
    const from = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
    const to = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
    const user = res.locals.user as SessionUser;
    const isManagement = user.role === 'GESCHAEFTSFUEHRUNG';
    const [residents, shifts, tasks, invoices, documentation] = await Promise.all([
      query('SELECT COUNT(*) AS count FROM residents WHERE active = TRUE'),
      query('SELECT COUNT(*) AS count FROM shifts WHERE shift_date >= $1 AND shift_date <= $2', [from, to]),
      query("SELECT COUNT(*) AS count FROM tasks WHERE status = 'OFFEN'"),
      isManagement ? query("SELECT COUNT(*) AS count FROM invoices WHERE status = 'OFFEN'") : Promise.resolve([]),
      query('SELECT COUNT(*) AS count FROM documentation_entries WHERE entry_date >= $1 AND entry_date <= $2', [from, to]),
    ]);
    const rows: unknown[][] = [
      ['Aktive Bewohner', residents[0].count],
      ['Schichten in dieser Woche', shifts[0].count],
      ['Offene Aufgaben', tasks[0].count],
      ['Dokumentation in dieser Woche', documentation[0].count],
    ];
    if (isManagement) rows.splice(3, 0, ['Offene Rechnungen', invoices[0]?.count ?? 0]);
    const body = `
      <h1>Wochenbericht</h1>
      <p class="muted">${from} bis ${to}</p>
      ${tableHtml(['Kennzahl', 'Wert'], rows)}
    `;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(printLayout('Wochenbericht', body));
  }),
);

reportsRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const user = res.locals.user as SessionUser;
    const isManagement = user.role === 'GESCHAEFTSFUEHRUNG';
    const [openInvoices, documentationByCategory, documentationThisMonth, shiftsThisMonth, invoicesByStatus] =
      await Promise.all([
        isManagement
          ? query(
              `SELECT i.id, i.invoice_number, i.due_date, i.status,
                      r.first_name AS resident_first_name, r.last_name AS resident_last_name,
                      ${AMOUNT_GROSS} AS amount_gross
               FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
               WHERE i.status = 'OFFEN'
               ORDER BY i.due_date`,
            )
          : Promise.resolve([]),
        query('SELECT category, COUNT(*) AS count FROM documentation_entries GROUP BY category ORDER BY count DESC'),
        query("SELECT COUNT(*) AS count FROM documentation_entries WHERE entry_date >= date_trunc('month', CURRENT_DATE)"),
        query(
          `SELECT p.first_name, p.last_name, COUNT(*) AS count
           FROM shifts s JOIN staff p ON p.id = s.staff_id
           WHERE s.shift_date >= date_trunc('month', CURRENT_DATE)
           GROUP BY p.id, p.first_name, p.last_name
           ORDER BY count DESC`,
        ),
        isManagement ? query('SELECT status, COUNT(*) AS count FROM invoices GROUP BY status') : Promise.resolve([]),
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
