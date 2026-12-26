import { Router } from 'express';
import { requireAuth, requireRole } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';

export const bedsRouter = Router();

bedsRouter.use(requireAuth);

const FIELDS = ['room', 'bed', 'resident_id'];

async function assertBedData(room: unknown, bed: unknown, residentId: unknown, excludeId?: number): Promise<void> {
  if (residentId) {
    const assigned = await queryOne(
      'SELECT id FROM beds WHERE resident_id = $1 AND id <> $2',
      [Number(residentId), excludeId ?? -1],
    );
    if (assigned) throw new HttpError(409, 'Dieser Bewohner ist bereits einem anderen Zimmer oder Bett zugewiesen.');
  }
  const duplicate = await queryOne('SELECT id FROM beds WHERE room = $1 AND bed = $2 AND id <> $3', [
    String(room),
    String(bed),
    excludeId ?? -1,
  ]);
  if (duplicate) throw new HttpError(409, 'Dieses Zimmer und Bett sind bereits vorhanden.');
}

bedsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT b.*, r.first_name AS resident_first_name, r.last_name AS resident_last_name, r.archived_at
       FROM beds b LEFT JOIN residents r ON r.id = b.resident_id
       ORDER BY b.room, b.bed`,
    );
    res.json(rows);
  }),
);

bedsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['room', 'bed']);
    const data = pick(req.body, FIELDS);
    await assertBedData(data.room, data.bed, data.resident_id);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO beds (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

bedsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne<Record<string, any>>('SELECT * FROM beds WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Bett nicht gefunden.');
    const data = pick(req.body, FIELDS);
    await assertBedData(
      data.room ?? existing.room,
      data.bed ?? existing.bed,
      data.resident_id !== undefined ? data.resident_id : existing.resident_id,
      id,
    );
    const updated = await updateRow('beds', id, data);
    if (!updated) throw new HttpError(404, 'Bett nicht gefunden.');
    res.json(await queryOne('SELECT * FROM beds WHERE id = $1', [id]));
  }),
);

bedsRouter.delete(
  '/:id',
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM beds WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Bett nicht gefunden.');
    res.json({ ok: true });
  }),
);
