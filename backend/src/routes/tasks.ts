import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const tasksRouter = Router();

tasksRouter.use(requireAuth);

const TASK_FIELDS = ['resident_id', 'title', 'description', 'due_date', 'status', 'priority', 'repeat_interval', 'assigned_to'];
const TASK_STATUSES = ['OFFEN', 'ERLEDIGT'];
const TASK_PRIORITIES = ['NIEDRIG', 'NORMAL', 'HOCH', 'DRINGEND'];
const REPEAT_INTERVALS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const REPEAT_SQL_INTERVALS: Record<string, string> = {
  DAILY: '1 day',
  WEEKLY: '7 days',
  MONTHLY: '1 month',
  YEARLY: '1 year',
};

interface TaskRow {
  id: number;
  resident_id: number | null;
  title: string;
  description: string | null;
  due_date: Date | string | null;
  status: string;
  priority: string;
  created_by: number | null;
  repeat_interval: string | null;
  assigned_to: number | null;
}

function validateRepeatInterval(value: unknown): void {
  if (value && !REPEAT_INTERVALS.includes(String(value))) {
    throw new HttpError(400, 'Ungültige Wiederholung.');
  }
}

function validatePriority(value: unknown): void {
  if (value !== undefined && !TASK_PRIORITIES.includes(String(value))) {
    throw new HttpError(400, 'Ungültige Priorität.');
  }
}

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
      `SELECT t.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
              u.name AS creator_name, a.name AS assignee_name
       FROM tasks t
       LEFT JOIN residents r ON r.id = t.resident_id
       LEFT JOIN users u ON u.id = t.created_by
       LEFT JOIN users a ON a.id = t.assigned_to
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
    validateRepeatInterval(req.body.repeat_interval);
    validatePriority(req.body.priority);
    const data = pick(req.body, TASK_FIELDS);
    data.created_by = res.locals.user.id;
    const keys = Object.keys(data);
    const rows = await query<TaskRow>(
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
    validateRepeatInterval(req.body.repeat_interval);
    validatePriority(req.body.priority);
    const id = Number(req.params.id);
    const existing = await queryOne<TaskRow>('SELECT * FROM tasks WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Aufgabe nicht gefunden.');
    await updateRow('tasks', id, pick(req.body, TASK_FIELDS));
    let nextTaskCreated = false;
    if (req.body.status === 'ERLEDIGT' && existing.status !== 'ERLEDIGT' && existing.repeat_interval) {
      const baseDate = existing.due_date instanceof Date
        ? existing.due_date.toISOString().slice(0, 10)
        : String(existing.due_date ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10);
      const next = await queryOne<{ next_due: Date }>(
        'SELECT (($1::date + $2::interval)::date) AS next_due',
        [baseDate, REPEAT_SQL_INTERVALS[existing.repeat_interval]],
      );
      if (next) {
        await query(
          `INSERT INTO tasks (resident_id, title, description, due_date, status, priority, created_by, repeat_interval, assigned_to)
           VALUES ($1, $2, $3, $4, 'OFFEN', $5, $6, $7, $8)`,
          [existing.resident_id, existing.title, existing.description, next.next_due, existing.priority, existing.created_by, existing.repeat_interval, existing.assigned_to],
        );
        nextTaskCreated = true;
      }
    }
    const updated = await queryOne<TaskRow>('SELECT * FROM tasks WHERE id = $1', [id]);
    res.json({ ...updated, next_task_created: nextTaskCreated });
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
