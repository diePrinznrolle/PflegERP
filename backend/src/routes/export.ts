import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { PoolClient } from 'pg';
import { requireAuth, requireRole } from '../auth';
import { createBackupData, getBackupDir, listBackups } from '../backup';
import { setSetting } from '../settings';
import { pool, query } from '../db';
import { asyncHandler, HttpError } from '../http';

export const exportRouter = Router();

function toCsv(rows: Record<string, unknown>[], columns: { key: string; label: string }[]): string {
  const escape = (value: unknown): string => {
    const s = value === null || value === undefined ? '' : String(value);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => c.label).join(';');
  const lines = rows.map((row) => columns.map((c) => escape(row[c.key])).join(';'));
  return '\uFEFF' + [header, ...lines].join('\r\n');
}

exportRouter.get(
  '/export/residents.csv',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT first_name, last_name, TO_CHAR(birth_date, 'DD.MM.YYYY') AS birth_date, phone, address, diagnosis,
              emergency_contact_name, emergency_contact_phone, TO_CHAR(admission_date, 'DD.MM.YYYY') AS admission_date, active
       FROM residents ORDER BY last_name, first_name`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'first_name', label: 'Vorname' },
      { key: 'last_name', label: 'Nachname' },
      { key: 'birth_date', label: 'Geburtsdatum' },
      { key: 'phone', label: 'Telefon' },
      { key: 'address', label: 'Adresse' },
      { key: 'diagnosis', label: 'Diagnose' },
      { key: 'emergency_contact_name', label: 'Notfallkontakt' },
      { key: 'emergency_contact_phone', label: 'Notfalltelefon' },
      { key: 'admission_date', label: 'Aufnahmedatum' },
      { key: 'active', label: 'Aktiv' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bewohner.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/invoices.csv',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT i.invoice_number, TO_CHAR(i.issue_date, 'DD.MM.YYYY') AS issue_date,
              TO_CHAR(i.due_date, 'DD.MM.YYYY') AS due_date, i.status, i.tax_rate,
              r.last_name || ', ' || r.first_name AS resident,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100) AS amount_gross
       FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
       ORDER BY i.issue_date DESC`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'invoice_number', label: 'Rechnungsnummer' },
      { key: 'issue_date', label: 'Ausstellungsdatum' },
      { key: 'due_date', label: 'Fälligkeitsdatum' },
      { key: 'status', label: 'Status' },
      { key: 'resident', label: 'Bewohner/in' },
      { key: 'amount_net', label: 'Netto' },
      { key: 'tax_rate', label: 'Steuersatz' },
      { key: 'amount_gross', label: 'Brutto' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rechnungen.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/accounting.csv',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT i.invoice_number, TO_CHAR(i.issue_date, 'DD.MM.YYYY') AS issue_date,
              TO_CHAR(i.due_date, 'DD.MM.YYYY') AS due_date, i.status,
              r.last_name || ', ' || r.first_name AS resident,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
              i.tax_rate,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100) AS amount_gross
       FROM invoices i LEFT JOIN residents r ON r.id = i.resident_id
       ORDER BY i.issue_date DESC`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'invoice_number', label: 'Belegnummer' },
      { key: 'issue_date', label: 'Belegdatum' },
      { key: 'due_date', label: 'Fälligkeitsdatum' },
      { key: 'status', label: 'Status' },
      { key: 'resident', label: 'Debitor' },
      { key: 'amount_net', label: 'Netto' },
      { key: 'tax_rate', label: 'Steuersatz' },
      { key: 'amount_gross', label: 'Brutto' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="buchhaltung.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/audit.csv',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    const rows = await query('SELECT user_name, method, path, created_at FROM audit_log ORDER BY id DESC');
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'created_at', label: 'Zeitpunkt' },
      { key: 'user_name', label: 'Benutzer' },
      { key: 'method', label: 'Aktion' },
      { key: 'path', label: 'Bereich' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="protokolle.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/backup',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    res.json(await createBackupData());
  }),
);

exportRouter.get(
  '/backup/list',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    res.json(await listBackups());
  }),
);

exportRouter.get(
  '/backup/file/:name',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const name = String(req.params.name);
    if (!/^pflegerp-backup-[\d-]+\.json$/.test(name)) throw new HttpError(400, 'Ungültiger Dateiname.');
    const filePath = path.join(await getBackupDir(), name);
    if (!fs.existsSync(filePath)) throw new HttpError(404, 'Backup nicht gefunden.');
    res.download(filePath, name);
  }),
);

exportRouter.get(
  '/settings/backup-dir',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    res.json({ backup_dir: await getBackupDir() });
  }),
);

exportRouter.put(
  '/settings/backup-dir',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const dir = String(req.body?.backup_dir ?? '').trim();
    if (!dir) throw new HttpError(400, 'Bitte einen Ordner angeben.');
    fs.mkdirSync(dir, { recursive: true });
    await setSetting('backup_dir', dir);
    res.json({ backup_dir: dir });
  }),
);

const DELETE_ORDER = [
  'sessions',
  'resident_history',
  'attachments',
  'tasks',
  'documentation_templates',
  'invoice_items',
  'qm_audit_items',
  'qm_measures',
  'qm_audits',
  'shifts',
  'documentation_entries',
  'invoices',
  'qm_goals',
  'absences',
  'staff',
  'vital_signs',
  'meal_orders',
  'admission_checklist',
  'beds',
  'messages',
  'assets',
  'visitors',
  'activities',
  'resident_custom_fields',
  'discharge_checklist',
  'notes',
  'residents',
  'audit_log',
  'users',
];

const INSERT_ORDER = [
  'residents',
  'users',
  'notes',
  'resident_history',
  'attachments',
  'tasks',
  'documentation_templates',
  'staff',
  'shifts',
  'documentation_entries',
  'invoices',
  'invoice_items',
  'qm_goals',
  'qm_measures',
  'qm_audits',
  'qm_audit_items',
  'audit_log',
  'vital_signs',
  'absences',
  'beds',
  'meal_orders',
  'admission_checklist',
  'messages',
  'assets',
  'visitors',
  'activities',
  'resident_custom_fields',
  'discharge_checklist',
];

async function restoreBackup(data: Record<string, unknown[]>): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const table of DELETE_ORDER) {
      await client.query(`DELETE FROM ${table}`);
    }
    for (const table of INSERT_ORDER) {
      const rows = (data[table] ?? []) as Record<string, unknown>[];
      for (let row of rows) {
        if (table === 'attachments' && row.file_data_base64) {
          row = { ...row, file_data: Buffer.from(String(row.file_data_base64), 'base64') };
          delete row.file_data_base64;
        }
        const keys = Object.keys(row);
        if (keys.length === 0) continue;
        await client.query(
          `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
          keys.map((key) => row[key]),
        );
      }
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT COALESCE(MAX(id), 1) FROM ${table}))`,
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

exportRouter.post(
  '/backup/restore',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (req, res) => {
    const data = req.body?.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new HttpError(400, 'Ungültiges Backup-Format.');
    }
    await restoreBackup(data as Record<string, unknown[]>);
    res.json({ ok: true });
  }),
);
