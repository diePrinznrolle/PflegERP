import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const vitalSignsRouter = Router();

vitalSignsRouter.use(requireAuth);

const FIELDS = [
  'resident_id',
  'measured_at',
  'blood_pressure_systolic',
  'blood_pressure_diastolic',
  'pulse',
  'temperature',
  'weight',
  'note',
];

vitalSignsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const residentId = Number(req.query.resident_id);
    if (!residentId) throw new HttpError(400, 'resident_id ist erforderlich.');
    const rows = await query('SELECT * FROM vital_signs WHERE resident_id = $1 ORDER BY measured_at DESC, id DESC', [
      residentId,
    ]);
    res.json(rows);
  }),
);

vitalSignsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['resident_id']);
    const data = pick(req.body, FIELDS);
    if (!data.measured_at) data.measured_at = new Date().toISOString().slice(0, 10);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO vital_signs (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

vitalSignsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('vital_signs', id, pick(req.body, FIELDS));
    if (!updated) throw new HttpError(404, 'Vitalwert nicht gefunden.');
    res.json(await queryOne('SELECT * FROM vital_signs WHERE id = $1', [id]));
  }),
);

vitalSignsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await query('DELETE FROM vital_signs WHERE id = $1', [Number(req.params.id)]);
    res.json({ ok: true });
  }),
);
