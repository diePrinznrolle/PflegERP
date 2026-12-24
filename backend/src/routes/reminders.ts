import { Router } from 'express';
import nodemailer from 'nodemailer';
import { requireAuth, requireRole } from '../auth';
import { query } from '../db';
import { asyncHandler } from '../http';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const [dueTasks, overdueInvoices] = await Promise.all([
      query(
        `SELECT t.id, t.title, TO_CHAR(t.due_date, 'DD.MM.YYYY') AS due_date, t.status,
                r.first_name AS resident_first_name, r.last_name AS resident_last_name
         FROM tasks t LEFT JOIN residents r ON r.id = t.resident_id
         WHERE t.status = 'OFFEN' AND t.due_date <= CURRENT_DATE
         ORDER BY t.due_date`,
      ),
      query(
        `SELECT i.id, i.invoice_number, TO_CHAR(i.due_date, 'DD.MM.YYYY') AS due_date, i.status,
                COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100) AS amount_gross
         FROM invoices i
         WHERE i.status = 'OFFEN' AND i.due_date < CURRENT_DATE
         ORDER BY i.due_date`,
      ),
    ]);
    res.json({ dueTasks, overdueInvoices });
  }),
);

notificationsRouter.post(
  '/send',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    const sent = await sendReminders();
    res.json({ sent });
  }),
);

export async function sendReminders(): Promise<number> {
  const dueTasks = await query(
    `SELECT id, title, TO_CHAR(due_date, 'DD.MM.YYYY') AS due_date FROM tasks WHERE status = 'OFFEN' AND due_date <= CURRENT_DATE`,
  );
  const overdueInvoices = await query(
    `SELECT id, invoice_number, TO_CHAR(due_date, 'DD.MM.YYYY') AS due_date FROM invoices WHERE status = 'OFFEN' AND due_date < CURRENT_DATE`,
  );
  const items = [
    ...dueTasks.map((t) => ({ kind: 'task', refId: t.id as number, text: `Aufgabe fällig: ${t.title} (${t.due_date})` })),
    ...overdueInvoices.map((i) => ({ kind: 'invoice', refId: i.id as number, text: `Rechnung überfällig: ${i.invoice_number} (${i.due_date})` })),
  ];
  if (items.length === 0) return 0;

  const transporter = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      })
    : nodemailer.createTransport({ jsonTransport: true });
  const to = process.env.SMTP_TO || process.env.SEED_ADMIN_EMAIL || 'admin@pflegerp.local';
  const from = process.env.SMTP_FROM || 'pflegerp@localhost';

  const lines: string[] = [];
  for (const item of items) {
    const inserted = await query(
      'INSERT INTO email_log (kind, ref_id, sent_on) VALUES ($1, $2, CURRENT_DATE) ON CONFLICT DO NOTHING RETURNING id',
      [item.kind, item.refId],
    );
    if (inserted.length === 0) continue;
    lines.push(item.text);
  }
  if (lines.length === 0) return 0;

  const text = `Folgende Erinnerungen sind fällig:\n\n${lines.join('\n')}`;
  await transporter.sendMail({ from, to, subject: 'PflegERP Erinnerungen', text });
  if (!process.env.SMTP_HOST) {
    console.log(`[PflegERP] SMTP nicht konfiguriert – E-Mail (jsonTransport) an ${to}:\n${text}`);
  } else {
    console.log(`[PflegERP] Erinnerungs-E-Mail an ${to} gesendet (${lines.length} Punkte).`);
  }
  return lines.length;
}
