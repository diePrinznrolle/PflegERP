import { NextFunction, Request, Response } from 'express';
import { queryOne } from './db';
import { HttpError } from './http';
import { getRolePermissions, PermissionKey } from './permissions';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: 'GESCHAEFTSFUEHRUNG' | 'VERWALTUNG' | 'PFLEGE';
  must_change_password: boolean;
  permissions: PermissionKey[];
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (res.locals.user) {
      next();
      return;
    }
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new HttpError(401, 'Anmeldung erforderlich.');
    const user = await queryOne<Omit<SessionUser, 'permissions'> & { expires_at: Date }>(
      `SELECT u.id, u.name, u.email, u.role, u.must_change_password, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND u.active = TRUE`,
      [token],
    );
    if (!user || new Date(user.expires_at) < new Date()) {
      throw new HttpError(401, 'Sitzung abgelaufen. Bitte erneut anmelden.');
    }
    if (!['GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE'].includes(user.role)) {
      throw new HttpError(403, 'Diese Rolle hat keinen Zugang zu PflegERP.');
    }
    if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
      throw new HttpError(403, 'Bitte zuerst das Passwort ändern.');
    }
    res.locals.user = { ...user, permissions: await getRolePermissions(user.role) } as SessionUser;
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
