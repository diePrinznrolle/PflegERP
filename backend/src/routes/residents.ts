import { Router } from 'express';
import { requireAuth, requireRole, SessionUser } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const residentsRouter = Router();

residentsRouter.use(requireAuth);

residentsRouter.use((req, res, next) => {
  const user = res.locals.user as SessionUser;
  if (user.role !== 'KUNDE') return next();
  if (req.method !== 'GET') return next(new HttpError(403, 'Keine Berechtigung.'));
  if (!user.resident_id) return next(new HttpError(403, 'Kein Bewohner zugewiesen.'));
  req.query.resident_id = String(user.resident_id);
  next();
});

const FIELDS = [
  'first_name',
  'last_name',
  'birth_date',
  'address',
  'phone',
  'diagnosis',
  'emergency_contact_name',
  'emergency_contact_phone',
  'admission_date',
  'notes',
  'active',
];

residentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.q) {
      params.push(`%${String(req.query.q)}%`);
      conditions.push(`(first_name ILIKE $${params.length} OR last_name ILIKE $${params.length})`);
    }
    if (req.query.resident_id) {
      params.push(Number(req.query.resident_id));
      conditions.push(`id = $${params.length}`);
    }
    if (req.query.active !== undefined) {
      params.push(req.query.active === 'true');
      conditions.push(`active = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const residents = await query(`SELECT * FROM residents ${where} ORDER BY last_name, first_name`, params);
    res.json(residents);
  }),
);

residentsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['first_name', 'last_name']);
    const data = pick(req.body, FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO residents (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

residentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = res.locals.user as SessionUser;
    if (user.role === 'KUNDE' && Number(req.params.id) !== user.resident_id) {
      throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    }
    const resident = await queryOne('SELECT * FROM residents WHERE id = $1', [Number(req.params.id)]);
    if (!resident) throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    res.json(resident);
  }),
);

residentsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('residents', id, pick(req.body, FIELDS));
    if (!updated) throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    const resident = await queryOne('SELECT * FROM residents WHERE id = $1', [id]);
    res.json(resident);
  }),
);

residentsRouter.delete(
  '/:id',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM residents WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Bewohner/in nicht gefunden.');
    res.json({ ok: true });
  }),
);
