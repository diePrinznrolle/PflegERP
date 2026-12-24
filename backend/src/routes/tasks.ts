import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const tasksRouter = Router();

tasksRouter.use(requireAuth);

const TASK_FIELDS = ['resident_id', 'title', 'description', 'due_date', 'status'];
const TASK_STATUSES = ['OFFEN', 'ERLEDIGT'];

tasksRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.status) {
      params.push(String(req.query.status));
      where = 'WHERE t.status = $1';
    }
    const tasks = await query(
      `SELECT t.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name, u.name AS creator_name
       FROM tasks t
       LEFT JOIN residents r ON r.id = t.resident_id
       LEFT JOIN users u ON u.id = t.created_by
       ${where}
       ORDER BY t.due_date NULLS LAST, t.id DESC`,
      params,
    );
    res.json(tasks);
  }),
);

tasksRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['title']);
    if (req.body.status && !TASK_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const data = pick(req.body, TASK_FIELDS);
    data.created_by = res.locals.user.id;
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO tasks (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

tasksRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    if (req.body.status && !TASK_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const id = Number(req.params.id);
    const updated = await updateRow('tasks', id, pick(req.body, TASK_FIELDS));
    if (!updated) throw new HttpError(404, 'Aufgabe nicht gefunden.');
    res.json(await queryOne('SELECT * FROM tasks WHERE id = $1', [id]));
  }),
);

tasksRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM tasks WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Aufgabe nicht gefunden.');
    res.json({ ok: true });
  }),
);
