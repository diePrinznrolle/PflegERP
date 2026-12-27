import { Router } from 'express';
import { requireAuth } from '../auth';
import { requirePermission } from '../permissions';
import { query } from '../db';
import { asyncHandler } from '../http';

export const auditRouter = Router();

auditRouter.use(requireAuth, requirePermission('audit'));

auditRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const entries = await query(
      'SELECT id, user_name, method, path, created_at FROM audit_log ORDER BY id DESC LIMIT 200',
    );
    res.json(entries);
  }),
);
