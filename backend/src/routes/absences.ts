import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const absencesRouter = Router();

absencesRouter.use(requireAuth);

const FIELDS = ['staff_id', 'type', 'start_date', 'end_date', 'note'];
const TYPES = ['URLAUB', 'KRANK', 'FORTBILDUNG', 'SONSTIGES'];

function validate(body: Record<string, unknown>): void {
  required(body, ['staff_id', 'type', 'start_date', 'end_date']);
  if (!TYPES.includes(String(body.type))) throw new HttpError(400, 'Ungültige Abwesenheitsart.');
  if (String(body.end_date) < String(body.start_date)) {
    throw new HttpError(400, 'Das Enddatum liegt vor dem Startdatum.');
  }
}

absencesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.staff_id) {
      params.push(Number(req.query.staff_id));
      conditions.push(`a.staff_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`a.end_date >= $${params.length}`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`a.start_date <= $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await query(
      `SELECT a.*, p.first_name AS staff_first_name, p.last_name AS staff_last_name
       FROM absences a JOIN staff p ON p.id = a.staff_id
       ${where}
       ORDER BY a.start_date DESC`,
      params,
    );
    res.json(rows);
  }),
);

absencesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    validate(req.body);
    const data = pick(req.body, FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO absences (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

absencesRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT * FROM absences WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
    const merged = { ...existing, ...req.body };
    validate(merged);
    const updated = await updateRow('absences', id, pick(req.body, FIELDS));
    if (!updated) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
    res.json(await queryOne('SELECT * FROM absences WHERE id = $1', [id]));
  }),
);

absencesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await query('DELETE FROM absences WHERE id = $1', [Number(req.params.id)]);
    res.json({ ok: true });
  }),
);
