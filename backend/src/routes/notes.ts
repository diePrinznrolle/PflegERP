import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const notesRouter = Router();

notesRouter.use(requireAuth);

notesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const user = res.locals.user as SessionUser;
    res.json(await query('SELECT * FROM notes WHERE user_id = $1 ORDER BY updated_at DESC', [user.id]));
  }),
);

notesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['title', 'content']);
    const user = res.locals.user as SessionUser;
    const data = pick(req.body, ['title', 'content']);
    const keys = [...Object.keys(data), 'user_id'];
    const rows = await query(
      `INSERT INTO notes (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      [...keys.slice(0, -1).map((key) => data[key]), user.id],
    );
    res.status(201).json(rows[0]);
  }),
);

notesRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = res.locals.user as SessionUser;
    const existing = await queryOne('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [id, user.id]);
    if (!existing) throw new HttpError(404, 'Notiz nicht gefunden.');
    await updateRow('notes', id, { ...pick(req.body, ['title', 'content']), updated_at: new Date() });
    res.json(await queryOne('SELECT * FROM notes WHERE id = $1', [id]));
  }),
);

notesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = res.locals.user as SessionUser;
    const rows = await query('DELETE FROM notes WHERE id = $1 AND user_id = $2 RETURNING id', [id, user.id]);
    if (rows.length === 0) throw new HttpError(404, 'Notiz nicht gefunden.');
    res.json({ ok: true });
  }),
);
