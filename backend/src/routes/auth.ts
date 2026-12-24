import { Router } from 'express';
import { requireAuth } from '../auth';
import { config } from '../config';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { generateToken, verifyPassword } from '../security';

export const authRouter = Router();

interface DbUser {
  id: number;
  name: string;
  email: string;
  role: string;
  password_hash: string;
  active: boolean;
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
    const token = generateToken();
    const expiresAt = new Date(Date.now() + config.sessionDurationHours * 3600 * 1000);
    await query('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)', [
      token,
      user.id,
      expiresAt,
    ]);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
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

authRouter.get('/me', requireAuth, (_req, res) => {
  res.json({ user: res.locals.user });
});
