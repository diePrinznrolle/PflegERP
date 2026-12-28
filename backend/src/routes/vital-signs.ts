import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';
import { logCustomerHistory } from '../history';
import { withVitalFlags } from '../vital';

export const vitalSignsRouter = Router();

vitalSignsRouter.use(requireAuth);

function statistic(rows: Record<string, unknown>[], key: string) {
  const values = rows.map((row) => Number(row[key])).filter((value) => Number.isFinite(value));
  if (values.length === 0) return null;
  return {
    count: values.length,
    avg: values.reduce((sum, value) => sum + value, 0) / values.length,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

vitalSignsRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const customerId = Number(req.query.customer_id);
    if (!customerId) throw new HttpError(400, 'customer_id ist erforderlich.');
    const rows = await query<Record<string, unknown>>(
      `SELECT blood_pressure_systolic, blood_pressure_diastolic, pulse, temperature, weight
       FROM vital_signs WHERE customer_id = $1`,
      [customerId],
    );
    res.json({
      systolic: statistic(rows, 'blood_pressure_systolic'),
      diastolic: statistic(rows, 'blood_pressure_diastolic'),
      pulse: statistic(rows, 'pulse'),
      temperature: statistic(rows, 'temperature'),
      weight: statistic(rows, 'weight'),
    });
  }),
);

const FIELDS = [
  'customer_id',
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
    const customerId = Number(req.query.customer_id);
    if (!customerId) throw new HttpError(400, 'customer_id ist erforderlich.');
    const rows = await query('SELECT * FROM vital_signs WHERE customer_id = $1 ORDER BY measured_at DESC, id DESC', [
      customerId,
    ]);
    res.json(rows.map((row) => withVitalFlags(row)));
  }),
);

vitalSignsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['customer_id']);
    const data = pick(req.body, FIELDS);
    if (!data.measured_at) data.measured_at = new Date().toISOString().slice(0, 10);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO vital_signs (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    await logCustomerHistory(
      Number(data.customer_id),
      'VITAL_CREATED',
      `Messung am ${data.measured_at ?? new Date().toISOString().slice(0, 10)} erfasst`,
      res.locals.user,
    );
    res.status(201).json(withVitalFlags(rows[0]));
  }),
);

vitalSignsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT * FROM vital_signs WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Vitalwert nicht gefunden.');
    const data = pick(req.body, FIELDS);
    await updateRow('vital_signs', id, data);
    await logCustomerHistory(
      Number(existing.customer_id),
      'VITAL_UPDATED',
      `Messung am ${String(existing.measured_at).slice(0, 10)} bearbeitet`,
      res.locals.user,
    );
    const updatedRow = await queryOne('SELECT * FROM vital_signs WHERE id = $1', [id]);
    if (!updatedRow) throw new HttpError(404, 'Vitalwert nicht gefunden.');
    res.json(withVitalFlags(updatedRow));
  }),
);

vitalSignsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT * FROM vital_signs WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Vitalwert nicht gefunden.');
    await query('DELETE FROM vital_signs WHERE id = $1', [id]);
    await logCustomerHistory(
      Number(existing.customer_id),
      'VITAL_DELETED',
      `Messung am ${String(existing.measured_at).slice(0, 10)} gelöscht`,
      res.locals.user,
    );
    res.json({ ok: true });
  }),
);
