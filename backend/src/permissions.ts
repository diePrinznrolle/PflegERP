import { NextFunction, Request, Response } from 'express';
import { pool, query } from './db';
import { HttpError } from './http';
import type { SessionUser } from './auth';

export const ROLE_KEYS = ['GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const PERMISSION_DEFINITIONS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'residents', label: 'Patienten- und Bewohnerakte' },
  { key: 'documentation', label: 'Pflegedokumentation' },
  { key: 'tasks', label: 'Aufgaben und Erinnerungen' },
  { key: 'staff', label: 'Personal und Dienstplan' },
  { key: 'invoices', label: 'Abrechnung und Finanzen' },
  { key: 'reports', label: 'Berichte' },
  { key: 'assets', label: 'Schlüssel und Zubehör' },
  { key: 'visitors', label: 'Besucherprotokoll' },
  { key: 'activities', label: 'Aktivitäten' },
  { key: 'messages', label: 'Nachrichten' },
  { key: 'notes', label: 'Notizblock' },
  { key: 'qm', label: 'Qualitätsmanagement' },
  { key: 'users', label: 'Benutzerverwaltung' },
  { key: 'audit', label: 'Änderungsprotokolle' },
  { key: 'exports', label: 'CSV-Exporte' },
  { key: 'settings', label: 'Systemeinstellungen und Backups' },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFINITIONS)[number]['key'];

const DEFAULT_PERMISSIONS: Record<RoleKey, PermissionKey[]> = {
  GESCHAEFTSFUEHRUNG: PERMISSION_DEFINITIONS.map((permission) => permission.key),
  VERWALTUNG: [
    'dashboard',
    'residents',
    'documentation',
    'tasks',
    'staff',
    'invoices',
    'reports',
    'assets',
    'messages',
    'notes',
    'qm',
    'exports',
  ],
  PFLEGE: [
    'dashboard',
    'residents',
    'documentation',
    'tasks',
    'staff',
    'assets',
    'messages',
    'notes',
    'qm',
    'exports',
  ],
};

export async function getRolePermissions(role: string): Promise<PermissionKey[]> {
  if (role === 'GESCHAEFTSFUEHRUNG') {
    return [...DEFAULT_PERMISSIONS.GESCHAEFTSFUEHRUNG];
  }
  if (!ROLE_KEYS.includes(role as RoleKey)) return [];
  const defaults = new Set<PermissionKey>(DEFAULT_PERMISSIONS[role as RoleKey]);
  const rows = await query<{ permission: string; allowed: boolean }>(
    'SELECT permission, allowed FROM role_permissions WHERE role = $1',
    [role],
  );
  for (const row of rows) {
    if (!PERMISSION_DEFINITIONS.some((permission) => permission.key === row.permission)) continue;
    if (row.allowed) defaults.add(row.permission as PermissionKey);
    else defaults.delete(row.permission as PermissionKey);
  }
  return [...defaults];
}

export async function getPermissionMatrix(): Promise<Record<RoleKey, PermissionKey[]>> {
  const matrix = {} as Record<RoleKey, PermissionKey[]>;
  for (const role of ROLE_KEYS) {
    matrix[role] = await getRolePermissions(role);
  }
  return matrix;
}

export async function setRolePermissions(role: string, permissions: unknown): Promise<void> {
  if (!ROLE_KEYS.includes(role as RoleKey)) throw new HttpError(400, 'Ungültige Rolle.');
  if (!Array.isArray(permissions)) throw new HttpError(400, 'Berechtigungen müssen eine Liste sein.');
  const validKeys = new Set<string>(PERMISSION_DEFINITIONS.map((permission) => permission.key));
  const selected = new Set<string>();
  for (const permission of permissions) {
    if (typeof permission !== 'string' || !validKeys.has(permission)) {
      throw new HttpError(400, 'Unbekannte Berechtigung.');
    }
    selected.add(permission);
  }
  if (role === 'GESCHAEFTSFUEHRUNG' && selected.size !== validKeys.size) {
    throw new HttpError(400, 'Die Geschäftsführung behält immer alle Rechte.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM role_permissions WHERE role = $1', [role]);
    for (const permission of validKeys) {
      await client.query(
        'INSERT INTO role_permissions (role, permission, allowed) VALUES ($1, $2, $3)',
        [role, permission, selected.has(permission)],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function requirePermission(permission: PermissionKey) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const user = res.locals.user as SessionUser | undefined;
    if (!user || (user.role !== 'GESCHAEFTSFUEHRUNG' && !user.permissions?.includes(permission))) {
      next(new HttpError(403, 'Keine Berechtigung für diese Aktion.'));
      return;
    }
    next();
  };
}

export function hasPermission(user: SessionUser, permission: PermissionKey): boolean {
  return user.role === 'GESCHAEFTSFUEHRUNG' || Boolean(user.permissions?.includes(permission));
}

const PREFIX_PERMISSIONS: Array<[string, PermissionKey]> = [
  ['/api/residents', 'residents'],
  ['/api/documentation', 'documentation'],
  ['/api/invoices', 'invoices'],
  ['/api/qm', 'qm'],
  ['/api/reports', 'reports'],
  ['/api/audit', 'audit'],
  ['/api/tasks', 'tasks'],
  ['/api/staff', 'staff'],
  ['/api/shifts', 'staff'],
  ['/api/absences', 'staff'],
  ['/api/attachments', 'residents'],
  ['/api/vital-signs', 'residents'],
  ['/api/admission', 'residents'],
  ['/api/custom-fields', 'residents'],
  ['/api/discharge', 'residents'],
  ['/api/assets', 'assets'],
  ['/api/visitors', 'visitors'],
  ['/api/activities', 'activities'],
  ['/api/messages', 'messages'],
  ['/api/notes', 'notes'],
  ['/api/dashboard', 'dashboard'],
  ['/api/notifications', 'dashboard'],
  ['/api/import/staff', 'staff'],
  ['/api/import/residents', 'residents'],
  ['/api/roles', 'users'],
  ['/api/backup', 'settings'],
  ['/api/settings', 'settings'],
];

export function authorizeRequest(req: Request, res: Response, next: NextFunction): void {
  const user = res.locals.user as SessionUser | undefined;
  if (!user) {
    next(new HttpError(401, 'Anmeldung erforderlich.'));
    return;
  }
  const path = req.originalUrl.split('?')[0];
  if (path.startsWith('/api/auth/') || path === '/api/search' || path.startsWith('/api/updates')) {
    next();
    return;
  }
  if (path === '/api/invoices/defaults') {
    if (!hasPermission(user, 'invoices') && !hasPermission(user, 'settings')) {
      next(new HttpError(403, 'Keine Berechtigung für diese Aktion.'));
      return;
    }
    next();
    return;
  }
  if (path === '/api/users' && req.method === 'GET') {
    next();
    return;
  }
  const required: PermissionKey[] = [];
  if (path.startsWith('/api/export/')) {
    required.push('exports');
    if (path.includes('invoices') || path.includes('accounting')) required.push('invoices');
    else if (path.includes('audit')) required.push('audit');
    else if (path.includes('staff') || path.includes('shifts')) required.push('staff');
    else required.push('residents');
  } else if (path.startsWith('/api/users')) {
    required.push('users');
  } else {
    const match = PREFIX_PERMISSIONS.find(([prefix]) => path.startsWith(prefix));
    if (match) required.push(match[1]);
  }
  if (required.some((permission) => !hasPermission(user, permission))) {
    next(new HttpError(403, 'Keine Berechtigung für diese Aktion.'));
    return;
  }
  next();
}
