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
  '/:residentId',
  asyncHandler(async (req, res) => {
    const residentId = Number(req.params.residentId);
    const resident = await queryOne('SELECT id FROM residents WHERE id = $1', [residentId]);
    if (!resident) throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    const rows = await query(
      'SELECT id, item, done FROM admission_checklist WHERE resident_id = $1 ORDER BY id',
      [residentId],
    );
    res.json(rows.length ? rows : DEFAULT_ITEMS.map((item) => ({ item, done: false })));
  }),
);

admissionRouter.put(
  '/:residentId',
  asyncHandler(async (req, res) => {
    const residentId = Number(req.params.residentId);
    const resident = await queryOne('SELECT id FROM residents WHERE id = $1', [residentId]);
    if (!resident) throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    await query('DELETE FROM admission_checklist WHERE resident_id = $1', [residentId]);
    for (const item of items) {
      if (!item?.item) continue;
      await query('INSERT INTO admission_checklist (resident_id, item, done) VALUES ($1, $2, $3)', [
        residentId,
        String(item.item),
        Boolean(item.done),
      ]);
    }
    res.json({ ok: true });
  }),
);
