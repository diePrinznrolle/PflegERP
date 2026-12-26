import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const absencesRouter = Router();

absencesRouter.use(requireAuth);

const FIELDS = ['staff_id', 'type', 'start_date', 'end_date', 'note'];
const TYPES = ['URLAUB', 'KRANK', 'FORTBILDUNG', 'SONSTIGES'];

function day(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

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

absencesRouter.get(
  '/:id/substitutions',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const absence = await queryOne('SELECT * FROM absences WHERE id = $1', [id]);
    if (!absence) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
    const periodStart = day(absence.start_date);
    const periodEnd = day(absence.end_date);
    const [absentShifts, candidates, allAbsences, allShifts] = await Promise.all([
      query('SELECT shift_date FROM shifts WHERE staff_id = $1 AND shift_date >= $2 AND shift_date <= $3', [
        absence.staff_id,
        periodStart,
        periodEnd,
      ]),
      query('SELECT id, first_name, last_name, position FROM staff WHERE active = TRUE AND id <> $1', [absence.staff_id]),
      query('SELECT staff_id, start_date, end_date FROM absences'),
      query('SELECT staff_id, shift_date FROM shifts'),
    ]);
    const absentDates = new Set(absentShifts.map((shift) => day(shift.shift_date)));
    const suggestions = candidates.filter((candidate) => {
      const isAbsent = allAbsences.some(
        (entry) =>
          entry.staff_id === candidate.id && day(entry.start_date) <= periodEnd && day(entry.end_date) >= periodStart,
      );
      if (isAbsent) return false;
      return !allShifts.some(
        (shift) => shift.staff_id === candidate.id && absentDates.has(day(shift.shift_date)),
      );
    });
    res.json(suggestions);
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
    const rows = await query('DELETE FROM absences WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
    res.json({ ok: true });
  }),
);
