import { Router } from 'express';
import { PoolClient } from 'pg';
import { requireAuth, requireRole } from '../auth';
import { getSetting, setSetting } from '../settings';
import { pool, query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick } from '../util';
import { formatDate, htmlEsc, printLayout, tableHtml } from '../print';

type Row = Record<string, any>;

export const invoicesRouter = Router();

invoicesRouter.use(requireAuth);

const INVOICE_FIELDS = [
  'customer_id',
  'issue_date',
  'due_date',
  'delivery_date',
  'supplier_name',
  'supplier_address',
  'supplier_tax_id',
  'supplier_vat_id',
  'supplier_phone',
  'supplier_email',
  'supplier_bank_name',
  'supplier_iban',
  'supplier_bic',
  'recipient_name',
  'recipient_address',
  'tax_rate',
  'status',
  'notes',
];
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

const INVOICE_DEFAULT_KEYS = [
  'supplier_name',
  'supplier_address',
  'supplier_tax_id',
  'supplier_vat_id',
  'supplier_phone',
  'supplier_email',
  'supplier_bank_name',
  'supplier_iban',
  'supplier_bic',
] as const;

function isMissing(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === '';
}

async function completeInvoiceData(client: PoolClient, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  for (const key of INVOICE_DEFAULT_KEYS) {
    if (!isMissing(data[key])) continue;
    const value = await getSetting(`invoice_${key}`);
    if (value) data[key] = value;
  }
  if (data.customer_id) {
    const result = await client.query<{ first_name: string; last_name: string; address: string | null }>(
      'SELECT first_name, last_name, address FROM customers WHERE id = $1',
      [Number(data.customer_id)],
    );
    const customer = result.rows[0];
    if (customer) {
      if (isMissing(data.recipient_name)) data.recipient_name = `${customer.last_name}, ${customer.first_name}`;
      if (isMissing(data.recipient_address) && customer.address) data.recipient_address = customer.address;
    }
  }
  if (isMissing(data.delivery_date) && !isMissing(data.issue_date)) data.delivery_date = data.issue_date;
  return data;
}

async function getCompanySettings(): Promise<Record<string, string>> {
  const settings: Record<string, string> = {};
  await Promise.all(
    INVOICE_DEFAULT_KEYS.map(async (key) => {
      settings[key] = (await getSetting(`invoice_${key}`)) || '';
    }),
  );
  return settings;
}

function validateInvoice(data: Record<string, unknown>, requireLegal = false): void {
  if (data.status !== undefined && !INVOICE_STATUSES.includes(String(data.status))) {
    throw new HttpError(400, 'Ungültiger Rechnungsstatus.');
  }
  if (data.tax_rate !== undefined && data.tax_rate !== null) {
    const taxRate = Number(data.tax_rate);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      throw new HttpError(400, 'Der Steuersatz muss zwischen 0 und 100 liegen.');
    }
  }
  if (!requireLegal) return;
  const labels: Record<string, string> = {
    supplier_name: 'Name des leistenden Unternehmers',
    supplier_address: 'Anschrift des leistenden Unternehmers',
    recipient_name: 'Name des Leistungsempfängers',
    recipient_address: 'Anschrift des Leistungsempfängers',
    delivery_date: 'Tag der Lieferung oder Leistung',
  };
  for (const [key, label] of Object.entries(labels)) {
    if (isMissing(data[key])) throw new HttpError(400, `Pflichtangabe nach § 14 Abs. 4 UStG fehlt: ${label}.`);
  }
  if (isMissing(data.supplier_tax_id) && isMissing(data.supplier_vat_id)) {
    throw new HttpError(400, 'Pflichtangabe nach § 14 Abs. 4 UStG fehlt: Steuernummer oder USt-IdNr.');
  }
}

function validateInvoiceItems(items: InvoiceItemInput[], requireLegal: boolean): void {
  if (!requireLegal) return;
  if (items.length === 0) throw new HttpError(400, 'Mindestens eine Leistung mit Menge und Bezeichnung ist erforderlich.');
  for (const item of items) {
    if (isMissing(item.description) || Number(item.quantity ?? 1) <= 0) {
      throw new HttpError(400, 'Jede Position benötigt eine Bezeichnung und eine gültige Menge.');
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
    `SELECT i.*, r.first_name AS customer_first_name, r.last_name AS customer_last_name,
            ${AMOUNT_SQL}
     FROM invoices i LEFT JOIN customers r ON r.id = i.customer_id
     WHERE i.id = $1`,
    [id],
  );
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  return invoice;
}

function invoiceAddress(value: unknown): string {
  return htmlEsc(value || '–').replace(/\n/g, '<br />');
}

async function invoiceDocument(invoice: Row, items: Row[], dunning: boolean): Promise<string> {
  const title = dunning ? `Mahnung ${invoice.invoice_number}` : `Rechnung ${invoice.invoice_number}`;
  const company = await getCompanySettings();
  for (const key of INVOICE_DEFAULT_KEYS) {
    if (isMissing(invoice[key]) && company[key]) invoice[key] = company[key];
  }
  const amountNet = Number(invoice.amount_net || 0);
  const amountGross = Number(invoice.amount_gross || 0);
  const amountTax = amountGross - amountNet;
  const recipientName = invoice.recipient_name || (invoice.customer_last_name ? `${invoice.customer_last_name}, ${invoice.customer_first_name}` : '');
  const recipientAddress = invoice.recipient_address || '';
  const rows = items.map((item) => [
    item.description,
    item.quantity,
    `${Number(item.unit_price).toFixed(2)} €`,
    `${(Number(item.quantity) * Number(item.unit_price)).toFixed(2)} €`,
  ]);
  const missing: string[] = [];
  if (!invoice.supplier_name) missing.push('Name des leistenden Unternehmers');
  if (!invoice.supplier_address) missing.push('Anschrift des leistenden Unternehmers');
  if (isMissing(invoice.supplier_tax_id) && isMissing(invoice.supplier_vat_id)) missing.push('Steuernummer oder USt-IdNr.');
  if (!recipientName) missing.push('Name des Leistungsempfängers');
  if (!recipientAddress) missing.push('Anschrift des Leistungsempfängers');
  if (!invoice.delivery_date) missing.push('Tag der Lieferung oder Leistung');
  const paymentDetails = [
    invoice.supplier_bank_name ? `Bank: ${invoiceAddress(invoice.supplier_bank_name)}` : '',
    invoice.supplier_iban ? `IBAN: ${invoiceAddress(invoice.supplier_iban)}` : '',
    invoice.supplier_bic ? `BIC: ${invoiceAddress(invoice.supplier_bic)}` : '',
  ].filter(Boolean);
  const body = `
    <h1>${htmlEsc(title)}</h1>
    <div class="invoice-parties">
      <p><strong>Leistender Unternehmer:</strong><br />
      ${invoiceAddress(invoice.supplier_name)}<br />
      ${invoiceAddress(invoice.supplier_address)}<br />
      ${invoice.supplier_tax_id ? `Steuernummer: ${invoiceAddress(invoice.supplier_tax_id)}<br />` : ''}
      ${invoice.supplier_vat_id ? `USt-IdNr.: ${invoiceAddress(invoice.supplier_vat_id)}<br />` : ''}
      ${invoice.supplier_phone ? `Telefon: ${invoiceAddress(invoice.supplier_phone)}<br />` : ''}
      ${invoice.supplier_email ? `E-Mail: ${invoiceAddress(invoice.supplier_email)}` : ''}</p>
      <p><strong>Leistungsempfänger:</strong><br />
      ${invoiceAddress(recipientName || '–')}${recipientAddress ? `<br />${invoiceAddress(recipientAddress)}` : ''}</p>
    </div>
    <p><strong>Rechnungsnummer:</strong> ${htmlEsc(invoice.invoice_number)}<br />
    <strong>Ausstellungsdatum:</strong> ${formatDate(invoice.issue_date)}<br />
    <strong>Tag der Lieferung oder Leistung:</strong> ${formatDate(invoice.delivery_date)}<br />
    <strong>Fällig am:</strong> ${formatDate(invoice.due_date)}</p>
    ${tableHtml(['Leistung', 'Menge', 'Einzelpreis', 'Netto'], rows)}
    <p><strong>Netto (nach Steuersatz):</strong> ${amountNet.toFixed(2)} €<br />
    <strong>Steuersatz:</strong> ${Number(invoice.tax_rate || 0).toFixed(2)} %<br />
    <strong>Steuerbetrag:</strong> ${amountTax.toFixed(2)} €<br />
    <strong>Bruttobetrag:</strong> ${amountGross.toFixed(2)} €</p>
    ${paymentDetails.length ? `<div class="invoice-payment"><strong>Zahlungsdaten:</strong><br />${paymentDetails.join('<br />')}</div>` : ''}
    ${missing.length ? `<p><strong>Hinweis:</strong> Beim Bearbeiten fehlen noch: ${htmlEsc(missing.join(', '))}.</p>` : ''}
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
  '/defaults',
  asyncHandler(async (_req, res) => {
    res.json(await getCompanySettings());
  }),
);

invoicesRouter.put(
  '/defaults',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    for (const key of INVOICE_DEFAULT_KEYS) {
      await setSetting(`invoice_${key}`, String(req.body?.[key] ?? '').trim());
    }
    res.json({ ok: true });
  }),
);

invoicesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(
      await query(
        `SELECT i.*, r.first_name AS customer_first_name, r.last_name AS customer_last_name,
                ${AMOUNT_SQL}
         FROM invoices i LEFT JOIN customers r ON r.id = i.customer_id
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
      await completeInvoiceData(client, data);
      validateInvoice(data, req.body.legal_required === true);
      validateInvoiceItems(items, req.body.legal_required === true);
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
      const existingResult = await client.query('SELECT * FROM invoices WHERE id = $1', [id]);
      const existing = existingResult.rows[0];
      if (!existing) throw new HttpError(404, 'Rechnung nicht gefunden.');
      const data = pick(req.body, INVOICE_FIELDS);
      if (req.body.legal_required === true) {
        const merged = { ...existing, ...data };
        await completeInvoiceData(client, merged);
        validateInvoice(merged, true);
        const itemsToValidate = items ?? (await client.query('SELECT description, quantity FROM invoice_items WHERE invoice_id = $1', [id])).rows;
        validateInvoiceItems(itemsToValidate, true);
        for (const key of INVOICE_FIELDS) {
          if (key in merged && merged[key] !== data[key]) data[key] = merged[key];
        }
      } else {
        validateInvoice(data);
      }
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
