import { Router } from 'express';
import { requireAuth, requireRole } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { hashPassword } from '../security';
import { pick, updateRow } from '../util';

export const usersRouter = Router();

usersRouter.use(requireAuth);

const ROLES = ['GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE', 'KUNDE'];

usersRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const users = await query(
      'SELECT id, name, email, role, active, resident_id, must_change_password, created_at FROM users ORDER BY name',
    );
    res.json(users);
  }),
);

usersRouter.post(
  '/',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    required(req.body, ['name', 'email', 'password', 'role']);
    if (!ROLES.includes(req.body.role)) {
      throw new HttpError(400, 'Ungültige Rolle.');
    }
    const email = String(req.body.email).toLowerCase();
    const existing = await queryOne('SELECT id FROM users WHERE email = $1', [email]);
    if (existing) throw new HttpError(409, 'Diese E-Mail ist bereits vergeben.');
    const rows = await query(
      `INSERT INTO users (name, email, password_hash, role, resident_id, must_change_password)
       VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id, name, email, role, active, resident_id, must_change_password`,
      [
        req.body.name,
        email,
        hashPassword(String(req.body.password)),
        req.body.role,
        req.body.resident_id ? Number(req.body.resident_id) : null,
      ],
    );
    res.status(201).json(rows[0]);
  }),
);

usersRouter.patch(
  '/:id',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const data = pick(req.body, ['name', 'email', 'role', 'active', 'resident_id']);
    if (data.email !== undefined) {
      const email = String(data.email ?? '').trim().toLowerCase();
      if (!email) throw new HttpError(400, 'E-Mail ist erforderlich.');
      const existing = await queryOne('SELECT id FROM users WHERE email = $1 AND id <> $2', [email, id]);
      if (existing) throw new HttpError(409, 'Diese E-Mail ist bereits vergeben.');
      data.email = email;
    }
    if (data.role && data.role !== 'KUNDE') data.resident_id = null;
    if (data.role !== undefined && !ROLES.includes(String(data.role))) {
      throw new HttpError(400, 'Ungültige Rolle.');
    }
    if (req.body.password) {
      data.password_hash = hashPassword(String(req.body.password));
      data.must_change_password = true;
    }
    const updated = await updateRow('users', id, data);
    if (!updated) throw new HttpError(404, 'Benutzer nicht gefunden.');
    const user = await queryOne(
      'SELECT id, name, email, role, active FROM users WHERE id = $1',
      [id],
    );
    res.json(user);
  }),
);
