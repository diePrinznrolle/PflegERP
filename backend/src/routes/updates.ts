import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { requireAuth } from '../auth';
import { asyncHandler } from '../http';

export const updatesRouter = Router();

function serverVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
    return String(pkg.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

function parseVersion(version: string): number[] {
  return version.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

function isNewer(server: string, current: string): boolean {
  const s = parseVersion(server);
  const c = parseVersion(current);
  for (let i = 0; i < 3; i += 1) {
    if (s[i] !== c[i]) return s[i] > c[i];
  }
  return false;
}

updatesRouter.get(
  '/check',
  requireAuth,
  asyncHandler(async (req, res) => {
    const current = String(req.query.current || '0.0.0');
    const server = serverVersion();
    res.json({
      updateAvailable: isNewer(server, current),
      serverVersion: server,
      currentVersion: current,
      downloadUrl: process.env.UPDATE_URL || 'https://github.com/diePrinznrolle/PflegERP',
    });
  }),
);
