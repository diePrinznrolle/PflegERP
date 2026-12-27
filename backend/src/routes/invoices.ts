import { Router } from 'express';
import { PoolClient } from 'pg';
import { requireAuth } from '../auth';
import { pool, query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick } from '../util';
import { formatDate, htmlEsc, printLayout, tableHtml } from '../print';

type Row = Record<string, any>;

export const invoicesRouter = Router();

invoicesRouter.use(requireAuth);

const INVOICE_FIELDS = ['resident_id', 'issue_date', 'due_date', 'tax_rate', 'status', 'notes'];
const INVOICE_STATUSES = ['ENTWURF', 'OFFEN', 'BEZAHLT', 'STORNIERT'];

const AMOUNT_SQL = `
  COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
  COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0)
    * (1 + i.tax_rate / 100) AS amount_gross`;

interface InvoiceItemInput {
  description: string;
  quantity?: number;
  unit_price?: number;
}

async function insertItems(client: PoolClient, invoiceId: number, items: InvoiceItemInput[]): Promise<void> {
  for (const item of items) {
    await client.query(
      'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES ($1, $2, $3, $4)',
      [invoiceId, item.description, item.quantity ?? 1, item.unit_price ?? 0],
    );
  }
}

function validateInvoice(data: Record<string, unknown>): void {
  if (data.status !== undefined && !INVOICE_STATUSES.includes(String(data.status))) {
    throw new HttpError(400, 'Ungültiger Rechnungsstatus.');
  }
  if (data.tax_rate !== undefined && data.tax_rate !== null) {
    const taxRate = Number(data.tax_rate);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      throw new HttpError(400, 'Der Steuersatz muss zwischen 0 und 100 liegen.');
    }
  }
}

async function nextInvoiceNumber(client: PoolClient, year: number, reserve: boolean): Promise<string> {
  await client.query('SELECT pg_advisory_xact_lock($1)', [741852]);
  const counter = await client.query<{ last_sequence: number }>(
    'SELECT last_sequence FROM invoice_counters WHERE year = $1 FOR UPDATE',
    [year],
  );
  const existing = await client.query<{ invoice_number: string }>(
    'SELECT invoice_number FROM invoices WHERE invoice_number LIKE $1',
    [`${year}%`],
  );
  let maximum = counter.rows[0]?.last_sequence ?? 0;
  const pattern = new RegExp(`^${year}(\\d+)$`);
  for (const row of existing.rows) {
    const match = row.invoice_number.match(pattern);
    if (match) maximum = Math.max(maximum, Number(match[1]));
  }
  const next = maximum + 1;
  if (reserve) {
    await client.query(
      `INSERT INTO invoice_counters (year, last_sequence) VALUES ($1, $2)
       ON CONFLICT (year) DO UPDATE SET last_sequence = EXCLUDED.last_sequence`,
      [year, next],
    );
  }
  return `${year}${String(next).padStart(3, '0')}`;
}

async function getInvoice(id: number): Promise<Row> {
  const invoice = await queryOne<Row>(
    `SELECT i.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
            ${AMOUNT_SQL}
     FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
     WHERE i.id = $1`,
    [id],
  );
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  return invoice;
}

async function invoiceDocument(invoice: Row, items: Row[], dunning: boolean): Promise<string> {
  const title = dunning ? `Mahnung ${invoice.invoice_number}` : `Rechnung ${invoice.invoice_number}`;
  const rows = items.map((item) => [
    item.description,
    item.quantity,
    `${Number(item.unit_price).toFixed(2)} €`,
    `${(Number(item.quantity) * Number(item.unit_price)).toFixed(2)} €`,
  ]);
  const body = `
    <h1>${htmlEsc(title)}</h1>
    <p>Rechnung vom ${formatDate(invoice.issue_date)}, fällig am ${formatDate(invoice.due_date)}</p>
    <p><strong>Debitor:</strong> ${invoice.resident_last_name ? htmlEsc(`${invoice.resident_last_name}, ${invoice.resident_first_name}`) : '–'}</p>
    ${tableHtml(['Position', 'Menge', 'Einzelpreis', 'Gesamt'], rows)}
    <p><strong>Netto:</strong> ${Number(invoice.amount_net || 0).toFixed(2)} €<br />
    <strong>Steuersatz:</strong> ${Number(invoice.tax_rate || 0).toFixed(2)} %<br />
    <strong>Bruttobetrag:</strong> ${Number(invoice.amount_gross || 0).toFixed(2)} €</p>
    ${dunning ? '<p>Bitte überweisen Sie den offenen Betrag bis zum genannten Fälligkeitsdatum.</p>' : '<p>Vielen Dank für Ihre Zahlung.</p>'}
  `;
  return printLayout(title, body);
}

invoicesRouter.get(
  '/next-number',
  asyncHandler(async (_req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const invoiceNumber = await nextInvoiceNumber(client, new Date().getFullYear(), false);
      await client.query('COMMIT');
      res.json({ invoice_number: invoiceNumber });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }),
);

invoicesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(
      await query(
        `SELECT i.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
                ${AMOUNT_SQL}
         FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
         ORDER BY i.issue_date DESC, i.id DESC`,
      ),
    );
  }),
);

invoicesRouter.get(
  '/:id/pdf',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const invoice = await getInvoice(id);
    const items = await query<Row>('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [id]);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(await invoiceDocument(invoice, items, false));
  }),
);

invoicesRouter.get(
  '/:id/dunning',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const invoice = await getInvoice(id);
    const items = await query<Row>('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [id]);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(await invoiceDocument(invoice, items, true));
  }),
);

invoicesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const invoice = await getInvoice(id);
    const items = await query('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [id]);
    res.json({ ...invoice, items });
  }),
);

invoicesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['issue_date', 'due_date']);
    const items = (req.body.items ?? []) as InvoiceItemInput[];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const data = pick(req.body, INVOICE_FIELDS);
      validateInvoice(data);
      data.invoice_number = await nextInvoiceNumber(client, new Date().getFullYear(), true);
      const keys = Object.keys(data);
      const result = await client.query(
        `INSERT INTO invoices (${keys.join(', ')})
         VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
         RETURNING *`,
        keys.map((key) => data[key]),
      );
      const invoice = result.rows[0];
      await insertItems(client, invoice.id, items);
      await client.query('COMMIT');
      res.status(201).json(invoice);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }),
);

invoicesRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const items = req.body.items as InvoiceItemInput[] | undefined;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const data = pick(req.body, INVOICE_FIELDS);
      validateInvoice(data);
      let updated = false;
      if (Object.keys(data).length > 0) {
        const sets = Object.keys(data)
          .map((key, index) => `${key} = $${index + 2}`)
          .join(', ');
        const result = await client.query(
          `UPDATE invoices SET ${sets} WHERE id = $1 RETURNING id`,
          [id, ...Object.values(data)],
        );
        updated = result.rows.length > 0;
      } else {
        const result = await client.query('SELECT id FROM invoices WHERE id = $1', [id]);
        updated = result.rows.length > 0;
      }
      if (!updated) throw new HttpError(404, 'Rechnung nicht gefunden.');
      if (items) {
        await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id]);
        await insertItems(client, id, items);
      }
      await client.query('COMMIT');
      res.json(await queryOne('SELECT * FROM invoices WHERE id = $1', [id]));
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }),
);
