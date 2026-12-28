import { Router, Request, Response } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';

export const attachmentsRouter = Router();

attachmentsRouter.use(requireAuth);

const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  txt: 'text/plain',
};

function contentTypeFor(file: { file_name: string; file_type: string | null }): string {
  const explicit = String(file.file_type || '').split(';')[0].trim().toLowerCase();
  if (explicit && explicit !== 'application/octet-stream') return explicit;
  const extension = file.file_name.split('.').pop()?.toLowerCase() || '';
  return CONTENT_TYPES[extension] || explicit || 'application/octet-stream';
}

async function sendAttachment(req: Request, res: Response, disposition: 'inline' | 'attachment'): Promise<void> {
  const file = await queryOne<{ file_name: string; file_type: string | null; file_data: Buffer }>(
    'SELECT file_name, file_type, file_data FROM attachments WHERE id = $1',
    [Number(req.params.id)],
  );
  if (!file) throw new HttpError(404, 'Datei nicht gefunden.');
  const contentType = contentTypeFor(file).replace(/[\r\n]/g, '');
  const fileName = file.file_name.replace(/[\r\n"\\]/g, '_');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `${disposition}; filename="${fileName}"`);
  res.send(file.file_data);
}

attachmentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.customer_id) {
      params.push(Number(req.query.customer_id));
      where = 'WHERE a.customer_id = $1';
    }
    const files = await query(
      `SELECT a.id, a.customer_id, a.file_name, a.file_type, a.created_at, octet_length(a.file_data) AS size,
              r.first_name AS customer_first_name, r.last_name AS customer_last_name, u.name AS uploader_name
       FROM attachments a
       LEFT JOIN customers r ON r.id = a.customer_id
       LEFT JOIN users u ON u.id = a.uploaded_by
       ${where}
       ORDER BY a.created_at DESC`,
      params,
    );
    res.json(files);
  }),
);

attachmentsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    required(req.body, ['customer_id', 'file_name', 'content_base64']);
    const buffer = Buffer.from(String(req.body.content_base64), 'base64');
    if (buffer.length === 0) throw new HttpError(400, 'Datei ist leer.');
    const rows = await query(
      `INSERT INTO attachments (customer_id, file_name, file_type, file_data, uploaded_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, file_name, file_type, created_at`,
      [
        Number(req.body.customer_id),
        String(req.body.file_name),
        req.body.file_type ? String(req.body.file_type) : 'application/octet-stream',
        buffer,
        res.locals.user.id,
      ],
    );
    res.status(201).json(rows[0]);
  }),
);

attachmentsRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const fileName = String(req.body.file_name ?? '').trim();
    if (!fileName) throw new HttpError(400, 'Dateiname ist erforderlich.');
    if (fileName.includes('/') || fileName.includes('\\')) {
      throw new HttpError(400, 'Der Dateiname darf keine Ordner enthalten.');
    }
    const rows = await query(
      'UPDATE attachments SET file_name = $1 WHERE id = $2 RETURNING id, file_name',
      [fileName, Number(req.params.id)],
    );
    if (rows.length === 0) throw new HttpError(404, 'Datei nicht gefunden.');
    res.json(rows[0]);
  }),
);

attachmentsRouter.get(
  '/:id/preview',
  asyncHandler(async (req, res) => {
    await sendAttachment(req, res, 'inline');
  }),
);

attachmentsRouter.get(
  '/:id/download',
  asyncHandler(async (req, res) => {
    await sendAttachment(req, res, 'attachment');
  }),
);

attachmentsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM attachments WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Datei nicht gefunden.');
    res.json({ ok: true });
  }),
);
