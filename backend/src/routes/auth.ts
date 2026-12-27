import { Router } from 'express';
import { requireAuth } from '../auth';
import { config } from '../config';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { generateToken, hashPassword, verifyPassword } from '../security';
import { getRolePermissions, ROLE_KEYS, RoleKey } from '../permissions';

export const authRouter = Router();

interface DbUser {
  id: number;
  name: string;
  email: string;
  role: string;
  password_hash: string;
  active: boolean;
  must_change_password: boolean;
}

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    required(req.body, ['email', 'password']);
    const user = await queryOne<DbUser>('SELECT * FROM users WHERE email = $1', [
      String(req.body.email).toLowerCase(),
    ]);
    if (!user || !user.active || !verifyPassword(req.body.password, user.password_hash)) {
      throw new HttpError(401, 'E-Mail oder Passwort falsch.');
    }
    if (!ROLE_KEYS.includes(user.role as RoleKey)) {
      throw new HttpError(403, 'Diese Rolle hat keinen Zugang zu PflegERP.');
    }
    const token = generateToken();
    const expiresAt = new Date(Date.now() + config.sessionDurationHours * 3600 * 1000);
    await query('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)', [
      token,
      user.id,
      expiresAt,
    ]);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        must_change_password: user.must_change_password,
        permissions: await getRolePermissions(user.role),
      },
    });
  }),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (_req, res) => {
    await query('DELETE FROM sessions WHERE token = $1', [res.locals.token]);
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    required(req.body, ['current_password', 'new_password']);
    const user = await queryOne<DbUser>('SELECT * FROM users WHERE id = $1', [res.locals.user.id]);
    if (!user || !verifyPassword(String(req.body.current_password), user.password_hash)) {
      throw new HttpError(400, 'Aktuelles Passwort ist falsch.');
    }
    const newPassword = String(req.body.new_password);
    if (newPassword.length < 8) {
      throw new HttpError(400, 'Neues Passwort muss mindestens 8 Zeichen haben.');
    }
    await query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [
      hashPassword(newPassword),
      user.id,
    ]);
    await query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [user.id, res.locals.token]);
    res.json({ ok: true });
  }),
);

authRouter.get('/me', requireAuth, (_req, res) => {
  res.json({ user: res.locals.user });
});
