import { Router } from 'express';
import { PoolClient } from 'pg';
import { requireAuth, requireRole } from '../auth';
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

const BACKUP_TABLES = [
  'users',
  'residents',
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
];

const DATE_COLUMNS: Record<string, string[]> = {
  residents: ['birth_date', 'admission_date'],
  staff: ['hire_date'],
  shifts: ['shift_date'],
  documentation_entries: ['entry_date'],
  invoices: ['issue_date', 'due_date'],
  qm_goals: ['target_date'],
  qm_measures: ['due_date'],
  qm_audits: ['audit_date'],
  tasks: ['due_date'],
};

function normalizeRows(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const columns = DATE_COLUMNS[table] ?? [];
  const pad = (n: number): string => String(n).padStart(2, '0');
  return rows.map((row) => {
    const copy = { ...row };
    for (const column of columns) {
      const value = copy[column];
      if (!value) continue;
      if (value instanceof Date) {
        copy[column] = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
      } else {
        copy[column] = String(value).slice(0, 10);
      }
    }
    return copy;
  });
}

exportRouter.get(
  '/backup',
  requireAuth,
  requireRole('GESCHAEFTSFUEHRUNG'),
  asyncHandler(async (_req, res) => {
    const data: Record<string, unknown[]> = {};
    for (const table of BACKUP_TABLES) {
      const rows = await query(`SELECT * FROM ${table}`);
      data[table] = normalizeRows(table, rows as Record<string, unknown>[]);
    }
    const attachmentRows = await query(
      `SELECT id, resident_id, file_name, file_type, uploaded_by, created_at, encode(file_data, 'base64') AS file_data_base64
       FROM attachments`,
    );
    data['attachments'] = attachmentRows as Record<string, unknown>[];
    res.json({ version: 1, created_at: new Date().toISOString(), data });
  }),
);

const DELETE_ORDER = [
  'sessions',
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
  'staff',
  'residents',
  'audit_log',
  'users',
];

const INSERT_ORDER = [
  'residents',
  'users',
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
