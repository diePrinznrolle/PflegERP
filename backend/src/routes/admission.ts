import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError } from '../http';

export const admissionRouter = Router();

admissionRouter.use(requireAuth);

const DEFAULT_ITEMS = [
  'Stammdaten vollständig',
  'Notfallkontakt eingetragen',
  'Allergien dokumentiert',
  'Vertrag und Versicherung vorhanden',
  'Zimmer zugewiesen',
  'Aufnahmegespräch durchgeführt',
];

admissionRouter.get(
  '/:customerId',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.params.customerId);
    const customer = await queryOne('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (!customer) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    const rows = await query(
      'SELECT id, item, done FROM admission_checklist WHERE customer_id = $1 ORDER BY id',
      [customerId],
    );
    res.json(rows.length ? rows : DEFAULT_ITEMS.map((item) => ({ item, done: false })));
  }),
);

admissionRouter.put(
  '/:customerId',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.params.customerId);
    const customer = await queryOne('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (!customer) throw new HttpError(404, 'Kunde/in nicht gefunden.');
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    await query('DELETE FROM admission_checklist WHERE customer_id = $1', [customerId]);
    for (const item of items) {
      if (!item?.item) continue;
      await query('INSERT INTO admission_checklist (customer_id, item, done) VALUES ($1, $2, $3)', [
        customerId,
        String(item.item),
        Boolean(item.done),
      ]);
    }
    res.json({ ok: true });
  }),
);
