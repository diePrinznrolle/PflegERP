import { Router } from 'express';
import { requireAuth, requireRole, SessionUser } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

type Row = Record<string, any>;

export const assetsRouter = Router();
assetsRouter.use(requireAuth);

assetsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(
      await query<Row>(
        `SELECT a.*, p.first_name AS staff_first_name, p.last_name AS staff_last_name
         FROM assets a LEFT JOIN staff p ON p.id = a.assigned_to_staff_id
         ORDER BY a.name`,
      ),
    );
  }),
);

assetsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['name']);
    const data = pick(req.body, ['name', 'type', 'assigned_to_staff_id', 'note']);
    const keys = Object.keys(data);
    const rows = await query<Row>(
      `INSERT INTO assets (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

assetsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('assets', id, pick(req.body, ['name', 'type', 'assigned_to_staff_id', 'note']));
    if (!updated) throw new HttpError(404, 'Eintrag nicht gefunden.');
    res.json(await queryOne<Row>('SELECT * FROM assets WHERE id = $1', [id]));
  }),
);

assetsRouter.delete(
  '/:id',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM assets WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Eintrag nicht gefunden.');
    res.json({ ok: true });
  }),
);

export const visitorsRouter = Router();
visitorsRouter.use(requireAuth);

visitorsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(
      await query<Row>(
        `SELECT v.*, r.first_name AS customer_first_name, r.last_name AS customer_last_name
         FROM visitors v JOIN customers r ON r.id = v.customer_id
         ORDER BY v.visit_date DESC, v.id DESC`,
      ),
    );
  }),
);

visitorsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['customer_id', 'visitor_name', 'visit_date']);
    const data = pick(req.body, ['customer_id', 'visitor_name', 'visit_date', 'purpose', 'note']);
    const keys = Object.keys(data);
    const rows = await query<Row>(
      `INSERT INTO visitors (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

visitorsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('visitors', id, pick(req.body, ['customer_id', 'visitor_name', 'visit_date', 'purpose', 'note']));
    if (!updated) throw new HttpError(404, 'Besuch nicht gefunden.');
    res.json(await queryOne<Row>('SELECT * FROM visitors WHERE id = $1', [id]));
  }),
);

visitorsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM visitors WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Besuch nicht gefunden.');
    res.json({ ok: true });
  }),
);

export const activitiesRouter = Router();
activitiesRouter.use(requireAuth);

activitiesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(await query<Row>('SELECT * FROM activities ORDER BY activity_date, start_time, id'));
  }),
);

activitiesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['title', 'activity_date']);
    const data = pick(req.body, ['title', 'activity_date', 'start_time', 'end_time', 'location', 'note']);
    const keys = Object.keys(data);
    const rows = await query<Row>(
      `INSERT INTO activities (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

activitiesRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('activities', id, pick(req.body, ['title', 'activity_date', 'start_time', 'end_time', 'location', 'note']));
    if (!updated) throw new HttpError(404, 'Aktivität nicht gefunden.');
    res.json(await queryOne<Row>('SELECT * FROM activities WHERE id = $1', [id]));
  }),
);

activitiesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM activities WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Aktivität nicht gefunden.');
    res.json({ ok: true });
  }),
);

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

messagesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const user = res.locals.user as SessionUser;
    res.json(
      await query<Row>(
        `SELECT m.*, s.name AS sender_name, r.name AS recipient_name
         FROM messages m
         LEFT JOIN users s ON s.id = m.sender_id
         LEFT JOIN users r ON r.id = m.recipient_id
         WHERE m.sender_id = $1 OR m.recipient_id = $1
         ORDER BY m.created_at DESC`,
        [user.id],
      ),
    );
  }),
);

messagesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['recipient_id', 'subject', 'body']);
    const user = res.locals.user as SessionUser;
    const rows = await query<Row>(
      `INSERT INTO messages (sender_id, recipient_id, subject, body)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [user.id, Number(req.body.recipient_id), String(req.body.subject), String(req.body.body)],
    );
    res.status(201).json(rows[0]);
  }),
);

messagesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const message = await queryOne<Row>('SELECT * FROM messages WHERE id = $1', [id]);
    if (!message) throw new HttpError(404, 'Nachricht nicht gefunden.');
    const user = res.locals.user as SessionUser;
    if (message.sender_id !== user.id && user.role !== 'GESCHAEFTSFUEHRUNG') {
      throw new HttpError(403, 'Keine Berechtigung.');
    }
    await query('DELETE FROM messages WHERE id = $1', [id]);
    res.json({ ok: true });
  }),
);

export const customFieldsRouter = Router();
customFieldsRouter.use(requireAuth);

customFieldsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.query.customer_id) throw new HttpError(400, 'customer_id ist erforderlich.');
    res.json(
      await query<Row>('SELECT * FROM customer_custom_fields WHERE customer_id = $1 ORDER BY id', [
        Number(req.query.customer_id),
      ]),
    );
  }),
);

customFieldsRouter.put(
  '/:customerId',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.params.customerId);
    const fields = Array.isArray(req.body?.fields) ? req.body.fields : [];
    await query('DELETE FROM customer_custom_fields WHERE customer_id = $1', [customerId]);
    for (const field of fields) {
      if (!field?.label) continue;
      await query('INSERT INTO customer_custom_fields (customer_id, label, value) VALUES ($1, $2, $3)', [
        customerId,
        String(field.label),
        field.value === null || field.value === undefined ? null : String(field.value),
      ]);
    }
    res.json({ ok: true });
  }),
);

export const dischargeRouter = Router();
dischargeRouter.use(requireAuth);

const DISCHARGE_DEFAULTS = [
  'Abrechnung abgeschlossen',
  'Übergabe an Angehörige oder Nachsorge',
  'Archivierung entschieden',
  'Schlüssel und Zubehör zurückgegeben',
  'Austrittsgespräch durchgeführt',
];

dischargeRouter.get(
  '/:customerId',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.params.customerId);
    const customer = await queryOne('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (!customer) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    const rows = await query<Row>('SELECT id, item, done FROM discharge_checklist WHERE customer_id = $1 ORDER BY id', [customerId]);
    res.json(rows.length ? rows : DISCHARGE_DEFAULTS.map((item) => ({ item, done: false })));
  }),
);

dischargeRouter.put(
  '/:customerId',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.params.customerId);
    const customer = await queryOne('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (!customer) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    await query('DELETE FROM discharge_checklist WHERE customer_id = $1', [customerId]);
    for (const item of items) {
      if (!item?.item) continue;
      await query('INSERT INTO discharge_checklist (customer_id, item, done) VALUES ($1, $2, $3)', [
        customerId,
        String(item.item),
        Boolean(item.done),
      ]);
    }
    res.json({ ok: true });
  }),
);
