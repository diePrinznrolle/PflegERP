import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick } from '../util';

export const mealsRouter = Router();

mealsRouter.use(requireAuth);

const FIELDS = ['resident_id', 'meal_date', 'meal', 'note'];
const MEALS = ['FRUEHSTUECK', 'MITTAG', 'ABEND'];

mealsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.date) {
      params.push(String(req.query.date));
      where = 'WHERE o.meal_date = $1';
    }
    const rows = await query(
      `SELECT o.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name
       FROM meal_orders o JOIN residents r ON r.id = o.resident_id
       ${where}
       ORDER BY o.meal_date, o.meal, r.last_name, r.first_name`,
      params,
    );
    res.json(rows);
  }),
);

mealsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['resident_id', 'meal_date', 'meal']);
    if (!MEALS.includes(String(req.body.meal))) throw new HttpError(400, 'Ungültige Mahlzeit.');
    const data = pick(req.body, FIELDS);
    const rows = await query(
      `INSERT INTO meal_orders (resident_id, meal_date, meal, note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (resident_id, meal_date, meal) DO UPDATE SET note = EXCLUDED.note
       RETURNING *`,
      [data.resident_id, data.meal_date, data.meal, data.note ?? null],
    );
    res.status(201).json(rows[0]);
  }),
);

mealsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM meal_orders WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Essensbestellung nicht gefunden.');
    res.json({ ok: true });
  }),
);
