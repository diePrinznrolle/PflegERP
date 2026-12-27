import { Router } from 'express';
import { requireAuth } from '../auth';
import { asyncHandler } from '../http';
import {
  getPermissionMatrix,
  PERMISSION_DEFINITIONS,
  requirePermission,
  setRolePermissions,
} from '../permissions';

export const rolesRouter = Router();

rolesRouter.use(requireAuth, requirePermission('users'));

rolesRouter.get(
  '/permissions',
  asyncHandler(async (_req, res) => {
    res.json({
      permissions: PERMISSION_DEFINITIONS,
      matrix: await getPermissionMatrix(),
    });
  }),
);

rolesRouter.put(
  '/permissions/:role',
  asyncHandler(async (req, res) => {
    await setRolePermissions(req.params.role, req.body?.permissions);
    res.json({ ok: true, matrix: await getPermissionMatrix() });
  }),
);
