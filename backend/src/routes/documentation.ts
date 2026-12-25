import { Router } from 'express';
import { requireAuth, SessionUser } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';
import { logResidentHistory } from '../history';

export const documentationRouter = Router();

documentationRouter.use(requireAuth);

documentationRouter.use((req, res, next) => {
  const user = res.locals.user as SessionUser;
  if (user.role !== 'KUNDE') return next();
  if (req.method !== 'GET') return next(new HttpError(403, 'Keine Berechtigung.'));
  if (!user.resident_id) return next(new HttpError(403, 'Kein Bewohner zugewiesen.'));
  req.query.resident_id = String(user.resident_id);
  next();
});

documentationRouter.get(
  '/templates',
  asyncHandler(async (_req, res) => {
    const templates = await query(
      'SELECT id, template_key, category, title, content, is_custom FROM documentation_templates ORDER BY is_custom, title',
    );
    res.json(templates);
  }),
);

const CATEGORIES = ['PFLEGEVERLAUF', 'MEDIKATION', 'HYGIENE', 'BEOBACHTUNG', 'SONSTIGES'];
const ENTRY_FIELDS = ['resident_id', 'entry_date', 'category', 'title', 'content'];

documentationRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.resident_id) {
      params.push(Number(req.query.resident_id));
      conditions.push(`d.resident_id = $${params.length}`);
    }
    if (req.query.category) {
      params.push(String(req.query.category));
      conditions.push(`d.category = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const entries = await query(
      `SELECT d.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name,
              u.name AS author_name
       FROM documentation_entries d
       JOIN residents r ON r.id = d.resident_id
       LEFT JOIN users u ON u.id = d.author_user_id
       ${where}
       ORDER BY d.entry_date DESC, d.id DESC`,
      params,
    );
    res.json(entries);
  }),
);

documentationRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['resident_id', 'entry_date', 'category', 'title', 'content']);
    if (!CATEGORIES.includes(req.body.category)) {
      throw new HttpError(400, 'Ungültige Kategorie.');
    }
    const data = pick(req.body, ENTRY_FIELDS);
    data.author_user_id = res.locals.user.id;
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO documentation_entries (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    await logResidentHistory(Number(data.resident_id), 'DOCUMENTATION_CREATED', String(data.title), res.locals.user);
    res.status(201).json(rows[0]);
  }),
);

documentationRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (req.body.category && !CATEGORIES.includes(req.body.category)) {
      throw new HttpError(400, 'Ungültige Kategorie.');
    }
    const existing = await queryOne('SELECT * FROM documentation_entries WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Dokumentationseintrag nicht gefunden.');
    await updateRow('documentation_entries', id, pick(req.body, ENTRY_FIELDS));
    await logResidentHistory(
      Number(existing.resident_id),
      'DOCUMENTATION_UPDATED',
      String(existing.title),
      res.locals.user,
    );
    res.json(await queryOne('SELECT * FROM documentation_entries WHERE id = $1', [id]));
  }),
);

documentationRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT * FROM documentation_entries WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Dokumentationseintrag nicht gefunden.');
    await query('DELETE FROM documentation_entries WHERE id = $1', [id]);
    await logResidentHistory(
      Number(existing.resident_id),
      'DOCUMENTATION_DELETED',
      String(existing.title),
      res.locals.user,
    );
    res.json({ ok: true });
  }),
);

documentationRouter.post(
  '/templates',
  asyncHandler(async (req, res) => {
    required(req.body, ['category', 'title', 'content']);
    if (!CATEGORIES.includes(req.body.category)) {
      throw new HttpError(400, 'Ungültige Kategorie.');
    }
    const rows = await query(
      `INSERT INTO documentation_templates (template_key, category, title, content, is_custom)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id, template_key, category, title, content, is_custom`,
      [`custom-${Date.now()}`, req.body.category, req.body.title, req.body.content],
    );
    res.status(201).json(rows[0]);
  }),
);

documentationRouter.put(
  '/templates/:id',
  asyncHandler(async (req, res) => {
    if (req.body.category && !CATEGORIES.includes(req.body.category)) {
      throw new HttpError(400, 'Ungültige Kategorie.');
    }
    const id = Number(req.params.id);
    const updated = await updateRow('documentation_templates', id, pick(req.body, ['category', 'title', 'content']));
    if (!updated) throw new HttpError(404, 'Vorlage nicht gefunden.');
    res.json(
      await queryOne('SELECT id, template_key, category, title, content, is_custom FROM documentation_templates WHERE id = $1', [
        id,
      ]),
    );
  }),
);

documentationRouter.delete(
  '/templates/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const template = await queryOne<{ is_custom: boolean }>('SELECT is_custom FROM documentation_templates WHERE id = $1', [id]);
    if (!template) throw new HttpError(404, 'Vorlage nicht gefunden.');
    if (!template.is_custom) throw new HttpError(400, 'Standardvorlagen können nicht gelöscht werden.');
    await query('DELETE FROM documentation_templates WHERE id = $1', [id]);
    res.json({ ok: true });
  }),
);
