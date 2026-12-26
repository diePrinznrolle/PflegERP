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

const INVOICE_FIELDS = [
  'resident_id',
  'invoice_number',
  'issue_date',
  'due_date',
  'tax_rate',
  'status',
  'notes',
];

const AMOUNT_SQL = `
  COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
  COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0)
    * (1 + i.tax_rate / 100) AS amount_gross`;

interface InvoiceItemInput {
  description: string;
  quantity?: number;
  unit_price?: number;
}

async function insertItems(
  client: PoolClient,
  invoiceId: number,
  items: InvoiceItemInput[],
): Promise<void> {
  for (const item of items) {
    await client.query(
      'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES ($1, $2, $3, $4)',
      [invoiceId, item.description, item.quantity ?? 1, item.unit_price ?? 0],
    );
  }
}

invoicesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const invoices = await query(
      `SELECT i.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
              ${AMOUNT_SQL}
       FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
       ORDER BY i.issue_date DESC, i.id DESC`,
    );
    res.json(invoices);
  }),
);

invoicesRouter.get(
  '/:id/dunning',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const invoice = await queryOne<Row>(
      `SELECT i.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
              ${AMOUNT_SQL}
       FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
       WHERE i.id = $1`,
      [id],
    );
    if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
    const items = await query<Row>('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [id]);
    const body = `
      <h1>Mahnung ${htmlEsc(invoice.invoice_number)}</h1>
      <p>Rechnung vom ${formatDate(invoice.issue_date)}, fällig am ${formatDate(invoice.due_date)}</p>
      <p><strong>Debitor:</strong> ${invoice.resident_last_name ? htmlEsc(`${invoice.resident_last_name}, ${invoice.resident_first_name}`) : '–'}</p>
      ${tableHtml(
        ['Position', 'Menge', 'Einzelpreis'],
        items.map((item) => [item.description, item.quantity, `${Number(item.unit_price).toFixed(2)} €`]),
      )}
      <p><strong>Bruttobetrag:</strong> ${Number(invoice.amount_gross || 0).toFixed(2)} €</p>
      <p>Bitte überweisen Sie den offenen Betrag bis zum genannten Fälligkeitsdatum. Bei Fragen wenden Sie sich an die Geschäftsführung.</p>
    `;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(printLayout(`Mahnung ${invoice.invoice_number}`, body));
  }),
);

invoicesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const invoice = await queryOne(
      `SELECT i.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
              ${AMOUNT_SQL}
       FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
       WHERE i.id = $1`,
      [id],
    );
    if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
    const items = await query('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [id]);
    res.json({ ...invoice, items });
  }),
);

invoicesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['invoice_number', 'issue_date', 'due_date']);
    const items = (req.body.items ?? []) as InvoiceItemInput[];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const data = pick(req.body, INVOICE_FIELDS);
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
