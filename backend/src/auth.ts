import { NextFunction, Request, Response } from 'express';
import { queryOne } from './db';
import { HttpError } from './http';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: 'GESCHAEFTSFUEHRUNG' | 'VERWALTUNG' | 'PFLEGE' | 'KUNDE';
  resident_id?: number | null;
  must_change_password: boolean;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new HttpError(401, 'Anmeldung erforderlich.');
    const user = await queryOne<SessionUser & { expires_at: Date }>(
      `SELECT u.id, u.name, u.email, u.role, u.resident_id, u.must_change_password, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND u.active = TRUE`,
      [token],
    );
    if (!user || new Date(user.expires_at) < new Date()) {
      throw new HttpError(401, 'Sitzung abgelaufen. Bitte erneut anmelden.');
    }
    if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
      throw new HttpError(403, 'Bitte zuerst das Passwort ändern.');
    }
    if (user.role === 'KUNDE') {
      const allowed = ['/api/auth/', '/api/residents', '/api/documentation', '/api/search'];
      if (!allowed.some((prefix) => req.originalUrl.startsWith(prefix))) {
        throw new HttpError(403, 'Keine Berechtigung für diesen Bereich.');
      }
    }
    res.locals.user = user as SessionUser;
    res.locals.token = token;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: string[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const user = res.locals.user as SessionUser | undefined;
    if (!user || !roles.includes(user.role)) {
      next(new HttpError(403, 'Keine Berechtigung für diese Aktion.'));
      return;
    }
    next();
  };
}
