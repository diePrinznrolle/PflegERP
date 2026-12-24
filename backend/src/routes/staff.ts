import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const staffRouter = Router();

staffRouter.use(requireAuth);

const STAFF_FIELDS = [
  'user_id',
  'first_name',
  'last_name',
  'position',
  'phone',
  'email',
  'hire_date',
  'active',
];

const SHIFT_FIELDS = ['staff_id', 'shift_date', 'start_time', 'end_time', 'shift_type', 'note'];

staffRouter.get(
  '/staff',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.q) {
      params.push(`%${String(req.query.q)}%`);
      where = `WHERE first_name ILIKE $1 OR last_name ILIKE $1`;
    }
    const staff = await query(`SELECT * FROM staff ${where} ORDER BY last_name, first_name`, params);
    res.json(staff);
  }),
);

staffRouter.post(
  '/staff',
  asyncHandler(async (req, res) => {
    required(req.body, ['first_name', 'last_name']);
    const data = pick(req.body, STAFF_FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO staff (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

staffRouter.put(
  '/staff/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('staff', id, pick(req.body, STAFF_FIELDS));
    if (!updated) throw new HttpError(404, 'Mitarbeiter/in nicht gefunden.');
    res.json(await queryOne('SELECT * FROM staff WHERE id = $1', [id]));
  }),
);

staffRouter.get(
  '/shifts',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.staff_id) {
      params.push(Number(req.query.staff_id));
      conditions.push(`s.staff_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`s.shift_date >= $${params.length}`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`s.shift_date <= $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const shifts = await query(
      `SELECT s.*, p.first_name AS staff_first_name, p.last_name AS staff_last_name
       FROM shifts s JOIN staff p ON p.id = s.staff_id
       ${where}
       ORDER BY s.shift_date DESC, s.start_time`,
      params,
    );
    res.json(shifts);
  }),
);

staffRouter.post(
  '/shifts',
  asyncHandler(async (req, res) => {
    required(req.body, ['staff_id', 'shift_date', 'start_time', 'end_time']);
    const data = pick(req.body, SHIFT_FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO shifts (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

staffRouter.put(
  '/shifts/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('shifts', id, pick(req.body, SHIFT_FIELDS));
    if (!updated) throw new HttpError(404, 'Schicht nicht gefunden.');
    res.json(await queryOne('SELECT * FROM shifts WHERE id = $1', [id]));
  }),
);

staffRouter.delete(
  '/shifts/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM shifts WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Schicht nicht gefunden.');
    res.json({ ok: true });
  }),
);
