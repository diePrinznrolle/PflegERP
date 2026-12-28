import { Router } from 'express';
import { requireAuth, requireRole } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';
import { logCustomerHistory } from '../history';
import { formatDate, formatDateTime, htmlEsc, printLayout, tableHtml } from '../print';
import { withVitalFlags } from '../vital';

export const customersRouter = Router();

customersRouter.use(requireAuth);

const FIELDS = [
  'first_name',
  'last_name',
  'birth_date',
  'address',
  'phone',
  'diagnosis',
  'emergency_contact_name',
  'emergency_contact_phone',
  'emergency_notes',
  'allergies',
  'admission_date',
  'notes',
  'active',
];

const REQUIRED_FIELDS: Array<[string, string]> = [
  ['first_name', 'Vorname'],
  ['last_name', 'Nachname'],
  ['birth_date', 'Geburtsdatum'],
  ['phone', 'Telefon'],
  ['address', 'Adresse'],
  ['diagnosis', 'Diagnose'],
  ['emergency_contact_name', 'Notfallkontakt (Name)'],
  ['emergency_contact_phone', 'Notfallkontakt (Telefon)'],
  ['admission_date', 'Aufnahmedatum'],
  ['allergies', 'Allergien (oder „keine“)'],
];

async function getCustomer(id: number) {
  const customer = await queryOne('SELECT * FROM customers WHERE id = $1', [id]);
  if (!customer) throw new HttpError(404, 'Kunde/in nicht gefunden.');
  return customer;
}

customersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.q) {
      params.push(`%${String(req.query.q)}%`);
      conditions.push(`(first_name ILIKE $${params.length} OR last_name ILIKE $${params.length})`);
    }
    if (req.query.customer_id) {
      params.push(Number(req.query.customer_id));
      conditions.push(`id = $${params.length}`);
    }
    if (req.query.archived === 'true') {
      conditions.push('archived_at IS NOT NULL');
    } else if (req.query.include_archived !== 'true') {
      conditions.push('archived_at IS NULL');
    }
    if (req.query.trashed === 'true') {
      conditions.push('deleted_at IS NOT NULL');
    } else {
      conditions.push('deleted_at IS NULL');
    }
    if (req.query.active !== undefined) {
      params.push(req.query.active === 'true');
      conditions.push(`active = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const customers = await query(`SELECT * FROM customers ${where} ORDER BY last_name, first_name`, params);
    res.json(customers);
  }),
);

customersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['first_name', 'last_name']);
    const data = pick(req.body, FIELDS);
    const existing = await queryOne(
      `SELECT id FROM customers WHERE first_name = $1 AND last_name = $2
       AND birth_date IS NOT DISTINCT FROM $3`,
      [data.first_name, data.last_name, data.birth_date ?? null],
    );
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO customers (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    await logCustomerHistory(
      Number(rows[0].id),
      'CREATED',
      `${rows[0].last_name}, ${rows[0].first_name} angelegt`,
      res.locals.user,
    );
    res.status(201).json({
      ...rows[0],
      ...(existing ? { warning: `Möglicher Duplikat: ${data.first_name} ${data.last_name} existiert bereits.` } : {}),
    });
  }),
);

customersRouter.get(
  '/:id/export',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const customer = await getCustomer(id);
    const [vitals, entries, history, tasks, attachments, invoices] = await Promise.all([
      query('SELECT * FROM vital_signs WHERE customer_id = $1 ORDER BY measured_at DESC, id DESC', [id]),
      query(
        `SELECT d.*, u.name AS author_name FROM documentation_entries d
         LEFT JOIN users u ON u.id = d.author_user_id
         WHERE d.customer_id = $1 ORDER BY d.entry_date DESC, d.id DESC`,
        [id],
      ),
      query('SELECT * FROM customer_history WHERE customer_id = $1 ORDER BY id DESC', [id]),
      query('SELECT * FROM tasks WHERE customer_id = $1 ORDER BY id DESC', [id]),
      query(
        `SELECT id, customer_id, file_name, file_type, uploaded_by, created_at,
                encode(file_data, 'base64') AS file_data_base64
         FROM attachments WHERE customer_id = $1 ORDER BY id`,
        [id],
      ),
      query('SELECT * FROM invoices WHERE customer_id = $1 ORDER BY id', [id]),
    ]);
    const invoiceItems = await query(
      `SELECT ii.* FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.customer_id = $1 ORDER BY ii.id`,
      [id],
    );
    res.setHeader('Content-Disposition', `attachment; filename="customer-${id}-export.json"`);
    res.json({
      exported_at: new Date().toISOString(),
      customer: customer,
      vital_signs: vitals.map((row) => withVitalFlags(row)),
      documentation_entries: entries,
      customer_history: history,
      tasks,
      invoices: invoices.map((invoice) => ({
        ...invoice,
        items: invoiceItems.filter((item) => item.invoice_id === invoice.id),
      })),
      attachments,
    });
  }),
);

customersRouter.get(
  '/:id/history',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await getCustomer(id);
    res.json(await query('SELECT * FROM customer_history WHERE customer_id = $1 ORDER BY id DESC', [id]));
  }),
);

customersRouter.get(
  '/:id/completeness',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const customer = await getCustomer(id);
    const missing = REQUIRED_FIELDS.filter(([key]) => {
      const value = customer[key];
      return value === null || value === undefined || String(value).trim() === '';
    }).map(([, labelText]) => labelText);
    res.json({ complete: missing.length === 0, missing });
  }),
);

customersRouter.get(
  '/:id/emergency-card',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const customer = await getCustomer(id);
    const name = `${customer.last_name}, ${customer.first_name}`;
    const rows = [
      ['Name', name],
      ['Geburtsdatum', formatDate(customer.birth_date)],
      ['Diagnose', customer.diagnosis || '–'],
      ['Notfallkontakt', customer.emergency_contact_name || '–'],
      ['Telefon Notfallkontakt', customer.emergency_contact_phone || '–'],
      ['Allergien', customer.allergies || '–'],
      ['Notfallhinweise', customer.emergency_notes || '–'],
    ];
    const body = `
      <h1>Notfallkarte: ${htmlEsc(name)}</h1>
      <p class="muted">Ausdruck aus PflegERP am ${htmlEsc(formatDate(new Date()))}</p>
      ${tableHtml(['Feld', 'Angabe'], rows)}
    `;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(printLayout(`Notfallkarte ${name}`, body));
  }),
);

customersRouter.get(
  '/:id/print',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const customer = await getCustomer(id);
    const [vitals, entries, history] = await Promise.all([
      query('SELECT * FROM vital_signs WHERE customer_id = $1 ORDER BY measured_at, id', [id]),
      query(
        `SELECT d.*, u.name AS author_name FROM documentation_entries d
         LEFT JOIN users u ON u.id = d.author_user_id
         WHERE d.customer_id = $1 ORDER BY d.entry_date, d.id`,
        [id],
      ),
      query('SELECT * FROM customer_history WHERE customer_id = $1 ORDER BY id', [id]),
    ]);
    const name = `${customer.last_name}, ${customer.first_name}`;
    const emergency = `<div class="emergency">
      <strong>Notfallkontakt:</strong> ${htmlEsc(customer.emergency_contact_name || '–')}<br />
      <strong>Telefon:</strong> ${htmlEsc(customer.emergency_contact_phone || '–')}<br />
      <strong>Allergien:</strong> ${htmlEsc(customer.allergies || '–')}<br />
      <strong>Notfallhinweise:</strong> ${htmlEsc(customer.emergency_notes || '–')}
    </div>`;
    const masterData = tableHtml(
      ['Feld', 'Angabe'],
      [
        ['Geburtsdatum', formatDate(customer.birth_date)],
        ['Telefon', customer.phone || '–'],
        ['Adresse', customer.address || '–'],
        ['Diagnose', customer.diagnosis || '–'],
        ['Aufnahmedatum', formatDate(customer.admission_date)],
        ['Notizen', customer.notes || '–'],
      ],
    );
    const vitalRows = vitals.map((vital) => [
      formatDate(vital.measured_at),
      vital.blood_pressure_systolic && vital.blood_pressure_diastolic
        ? `${vital.blood_pressure_systolic}/${vital.blood_pressure_diastolic}`
        : '–',
      vital.pulse ?? '–',
      vital.temperature !== null ? `${vital.temperature} °C` : '–',
      vital.weight !== null ? `${vital.weight} kg` : '–',
      vital.note || '–',
    ]);
    const documentationRows = entries.map((entry) => [
      formatDate(entry.entry_date),
      entry.category,
      entry.title,
      entry.content,
      entry.author_name || '–',
    ]);
    const historyRows = history.map((entry) => [
      formatDateTime(entry.created_at),
      entry.user_name || '–',
      entry.action,
      entry.details || '–',
    ]);
    const body = `
      <h1>Kundenakte: ${htmlEsc(name)}</h1>
      <p class="muted">Ausdruck aus PflegERP am ${htmlEsc(formatDateTime(new Date()))}</p>
      ${emergency}
      <h2>Stammdaten</h2>
      ${masterData}
      <h2>Vitalwerte</h2>
      ${tableHtml(['Datum', 'Blutdruck', 'Puls', 'Temperatur', 'Gewicht', 'Notiz'], vitalRows)}
      <h2>Dokumentation</h2>
      ${tableHtml(['Datum', 'Kategorie', 'Titel', 'Inhalt', 'Autor'], documentationRows)}
      <h2>Änderungshistorie</h2>
      ${tableHtml(['Zeitpunkt', 'Benutzer', 'Aktion', 'Details'], historyRows)}
    `;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(printLayout(`Kundenakte ${name}`, body));
  }),
);

customersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    res.json(await getCustomer(id));
  }),
);

customersRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const data = pick(req.body, FIELDS);
    const updated = await updateRow('customers', id, data);
    if (!updated) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    if (Object.keys(data).length > 0) {
      await logCustomerHistory(
        id,
        'UPDATED',
        `Geänderte Felder: ${Object.keys(data).join(', ')}`,
        res.locals.user,
      );
    }
    res.json(await getCustomer(id));
  }),
);

customersRouter.post(
  '/:id/archive',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await query('UPDATE customers SET active = FALSE, archived_at = NOW() WHERE id = $1 RETURNING *', [id]);
    if (rows.length === 0) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    await logCustomerHistory(id, 'ARCHIVED', 'Kunde/in archiviert', res.locals.user);
    res.json(rows[0]);
  }),
);

customersRouter.post(
  '/:id/unarchive',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await query('UPDATE customers SET active = TRUE, archived_at = NULL WHERE id = $1 RETURNING *', [id]);
    if (rows.length === 0) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    await logCustomerHistory(id, 'UNARCHIVED', 'Kunde/in wiederhergestellt', res.locals.user);
    res.json(rows[0]);
  }),
);

customersRouter.delete(
  '/:id',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const customer = await getCustomer(id);
    if (customer.deleted_at) throw new HttpError(400, 'Kunde/in befindet sich bereits im Papierkorb.');
    const rows = await query('UPDATE customers SET deleted_at = NOW() WHERE id = $1 RETURNING *', [id]);
    await logCustomerHistory(id, 'TRASHED', `${customer.last_name}, ${customer.first_name} in den Papierkorb verschoben`, res.locals.user);
    res.json(rows[0]);
  }),
);

customersRouter.post(
  '/:id/restore',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await query(
      'UPDATE customers SET deleted_at = NULL WHERE id = $1 AND deleted_at IS NOT NULL RETURNING *',
      [id],
    );
    if (rows.length === 0) throw new HttpError(404, 'Kunde/in nicht im Papierkorb gefunden.');
    await logCustomerHistory(id, 'RESTORED', 'Kunde/in aus dem Papierkorb wiederhergestellt', res.locals.user);
    res.json(rows[0]);
  }),
);
