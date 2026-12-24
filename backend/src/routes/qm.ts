import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const qmRouter = Router();

qmRouter.use(requireAuth);

const GOAL_FIELDS = ['title', 'description', 'responsible_user_id', 'target_date', 'status'];
const MEASURE_FIELDS = ['goal_id', 'title', 'description', 'due_date', 'status'];
const AUDIT_FIELDS = ['title', 'audit_date', 'auditor_user_id', 'result', 'notes'];

const GOAL_STATUSES = ['OFFEN', 'IN_ARBEIT', 'ERREICHT'];
const MEASURE_STATUSES = ['OFFEN', 'IN_ARBEIT', 'ERLEDIGT'];
const AUDIT_RESULTS = ['NICHT_BEWERTET', 'BESTANDEN', 'NICHT_BESTANDEN'];

interface AuditItemInput {
  item_text: string;
  checked?: boolean;
  comment?: string;
}

qmRouter.get(
  '/goals',
  asyncHandler(async (_req, res) => {
    const goals = await query(
      `SELECT g.*, u.name AS responsible_name
       FROM qm_goals g LEFT JOIN users u ON u.id = g.responsible_user_id
       ORDER BY g.created_at DESC`,
    );
    res.json(goals);
  }),
);

qmRouter.post(
  '/goals',
  asyncHandler(async (req, res) => {
    required(req.body, ['title']);
    if (req.body.status && !GOAL_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const data = pick(req.body, GOAL_FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO qm_goals (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

qmRouter.put(
  '/goals/:id',
  asyncHandler(async (req, res) => {
    if (req.body.status && !GOAL_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const id = Number(req.params.id);
    const updated = await updateRow('qm_goals', id, pick(req.body, GOAL_FIELDS));
    if (!updated) throw new HttpError(404, 'Qualitätsziel nicht gefunden.');
    res.json(await queryOne('SELECT * FROM qm_goals WHERE id = $1', [id]));
  }),
);

qmRouter.get(
  '/measures',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.goal_id) {
      params.push(Number(req.query.goal_id));
      where = 'WHERE m.goal_id = $1';
    }
    const measures = await query(
      `SELECT m.*, g.title AS goal_title
       FROM qm_measures m LEFT JOIN qm_goals g ON g.id = m.goal_id
       ${where}
       ORDER BY m.created_at DESC`,
      params,
    );
    res.json(measures);
  }),
);

qmRouter.post(
  '/measures',
  asyncHandler(async (req, res) => {
    required(req.body, ['title']);
    if (req.body.status && !MEASURE_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const data = pick(req.body, MEASURE_FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO qm_measures (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

qmRouter.put(
  '/measures/:id',
  asyncHandler(async (req, res) => {
    if (req.body.status && !MEASURE_STATUSES.includes(req.body.status)) {
      throw new HttpError(400, 'Ungültiger Status.');
    }
    const id = Number(req.params.id);
    const updated = await updateRow('qm_measures', id, pick(req.body, MEASURE_FIELDS));
    if (!updated) throw new HttpError(404, 'Maßnahme nicht gefunden.');
    res.json(await queryOne('SELECT * FROM qm_measures WHERE id = $1', [id]));
  }),
);

qmRouter.get(
  '/audits',
  asyncHandler(async (_req, res) => {
    const audits = await query(
      `SELECT a.*, u.name AS auditor_name,
              (SELECT COUNT(*) FROM qm_audit_items WHERE audit_id = a.id) AS item_count,
              (SELECT COUNT(*) FROM qm_audit_items WHERE audit_id = a.id AND checked) AS checked_count
       FROM qm_audits a LEFT JOIN users u ON u.id = a.auditor_user_id
       ORDER BY a.audit_date DESC, a.id DESC`,
    );
    res.json(audits);
  }),
);

qmRouter.get(
  '/audits/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const audit = await queryOne('SELECT * FROM qm_audits WHERE id = $1', [id]);
    if (!audit) throw new HttpError(404, 'Audit nicht gefunden.');
    const items = await query('SELECT * FROM qm_audit_items WHERE audit_id = $1 ORDER BY id', [id]);
    res.json({ ...audit, items });
  }),
);

qmRouter.post(
  '/audits',
  asyncHandler(async (req, res) => {
    required(req.body, ['title', 'audit_date']);
    if (req.body.result && !AUDIT_RESULTS.includes(req.body.result)) {
      throw new HttpError(400, 'Ungültiges Ergebnis.');
    }
    const items = (req.body.items ?? []) as AuditItemInput[];
    const data = pick(req.body, AUDIT_FIELDS);
    data.auditor_user_id = res.locals.user.id;
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO qm_audits (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    const audit = rows[0];
    for (const item of items) {
      await query(
        'INSERT INTO qm_audit_items (audit_id, item_text, checked, comment) VALUES ($1, $2, $3, $4)',
        [audit.id, item.item_text, item.checked ?? false, item.comment ?? null],
      );
    }
    res.status(201).json(audit);
  }),
);

qmRouter.put(
  '/audits/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (req.body.result && !AUDIT_RESULTS.includes(req.body.result)) {
      throw new HttpError(400, 'Ungültiges Ergebnis.');
    }
    const items = req.body.items as AuditItemInput[] | undefined;
    const updated = await updateRow('qm_audits', id, pick(req.body, AUDIT_FIELDS));
    if (!updated) throw new HttpError(404, 'Audit nicht gefunden.');
    if (items) {
      await query('DELETE FROM qm_audit_items WHERE audit_id = $1', [id]);
      for (const item of items) {
        await query(
          'INSERT INTO qm_audit_items (audit_id, item_text, checked, comment) VALUES ($1, $2, $3, $4)',
          [id, item.item_text, item.checked ?? false, item.comment ?? null],
        );
      }
    }
    res.json(await queryOne('SELECT * FROM qm_audits WHERE id = $1', [id]));
  }),
);

qmRouter.get(
  '/reports/overview',
  asyncHandler(async (_req, res) => {
    const [goals, measures, audits, recentAudits] = await Promise.all([
      query('SELECT status, COUNT(*) AS count FROM qm_goals GROUP BY status'),
      query('SELECT status, COUNT(*) AS count FROM qm_measures GROUP BY status'),
      query('SELECT result, COUNT(*) AS count FROM qm_audits GROUP BY result'),
      query(
        `SELECT a.id, a.title, a.audit_date, a.result, u.name AS auditor_name
         FROM qm_audits a LEFT JOIN users u ON u.id = a.auditor_user_id
         ORDER BY a.audit_date DESC LIMIT 10`,
      ),
    ]);
    res.json({ goals, measures, audits, recentAudits });
  }),
);
