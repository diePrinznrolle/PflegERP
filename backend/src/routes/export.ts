import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { PoolClient } from 'pg';
import { requireAuth } from '../auth';
import { requirePermission } from '../permissions';
import {
  BACKUP_TABLES,
  createBackupData,
  getBackupDir,
  getBackupStatus,
  listBackups,
  setAutoBackupEnabled,
} from '../backup';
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
  '/export/staff.csv',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT first_name, last_name, position, phone, email,
              TO_CHAR(hire_date, 'DD.MM.YYYY') AS hire_date, vacation_days, active
       FROM staff ORDER BY last_name, first_name`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'first_name', label: 'Vorname' },
      { key: 'last_name', label: 'Nachname' },
      { key: 'position', label: 'Position' },
      { key: 'phone', label: 'Telefon' },
      { key: 'email', label: 'E-Mail' },
      { key: 'hire_date', label: 'Eintrittsdatum' },
      { key: 'vacation_days', label: 'Urlaubstage' },
      { key: 'active', label: 'Aktiv' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="personal.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/shifts.csv',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`COALESCE(s.end_date, s.shift_date) >= $${params.length}`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`s.shift_date <= $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await query(
      `SELECT TO_CHAR(s.shift_date, 'DD.MM.YYYY') AS datum,
              TO_CHAR(COALESCE(s.end_date, s.shift_date), 'DD.MM.YYYY') AS bis_datum,
              p.last_name || ', ' || p.first_name AS mitarbeiter,
              TO_CHAR(s.start_time, 'HH24:MI') AS von,
              TO_CHAR(s.end_time, 'HH24:MI') AS bis,
              s.shift_type, s.note
       FROM shifts s JOIN staff p ON p.id = s.staff_id
       ${where} ORDER BY s.shift_date, s.start_time`,
      params,
    );
    const labels: Record<string, string> = { FRUEH: 'Früh', SPAET: 'Spät', NACHT: 'Nacht' };
    const csv = toCsv(
      (rows as Record<string, unknown>[]).map((row) => ({
        ...row,
        schicht: labels[String(row.shift_type)] || row.shift_type,
      })),
      [
        { key: 'datum', label: 'Von Datum' },
        { key: 'bis_datum', label: 'Bis Datum' },
        { key: 'mitarbeiter', label: 'Mitarbeiter/in' },
        { key: 'von', label: 'Von Uhrzeit' },
        { key: 'bis', label: 'Bis Uhrzeit' },
        { key: 'schicht', label: 'Schicht' },
        { key: 'note', label: 'Notiz / Kunde / Adresse' },
      ],
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dienstplan.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/vital-signs.csv',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.customer_id) {
      params.push(Number(req.query.customer_id));
      where = 'WHERE customer_id = $1';
    }
    const rows = await query(
      `SELECT TO_CHAR(measured_at, 'DD.MM.YYYY') AS measured_at,
              blood_pressure_systolic, blood_pressure_diastolic, pulse, temperature, weight, note
       FROM vital_signs ${where} ORDER BY measured_at, id`,
      params,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'measured_at', label: 'Datum' },
      { key: 'blood_pressure_systolic', label: 'Blutdruck systolisch' },
      { key: 'blood_pressure_diastolic', label: 'Blutdruck diastolisch' },
      { key: 'pulse', label: 'Puls' },
      { key: 'temperature', label: 'Temperatur' },
      { key: 'weight', label: 'Gewicht' },
      { key: 'note', label: 'Notiz' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vitalwerte.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/documentation.csv',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.customer_id) {
      params.push(Number(req.query.customer_id));
      where = 'WHERE d.customer_id = $1';
    }
    const rows = await query(
      `SELECT TO_CHAR(d.entry_date, 'DD.MM.YYYY') AS entry_date,
              d.category, d.title, d.content, u.name AS author_name
       FROM documentation_entries d LEFT JOIN users u ON u.id = d.author_user_id
       ${where} ORDER BY d.entry_date, d.id`,
      params,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'entry_date', label: 'Datum' },
      { key: 'category', label: 'Kategorie' },
      { key: 'title', label: 'Titel' },
      { key: 'content', label: 'Inhalt' },
      { key: 'author_name', label: 'Autor' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dokumentation.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/history.csv',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.customer_id) {
      params.push(Number(req.query.customer_id));
      where = 'WHERE customer_id = $1';
    }
    const rows = await query(
      `SELECT TO_CHAR(created_at, 'DD.MM.YYYY HH24:MI') AS created_at,
              user_name, action, details
       FROM customer_history ${where} ORDER BY id DESC`,
      params,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'created_at', label: 'Zeitpunkt' },
      { key: 'user_name', label: 'Benutzer' },
      { key: 'action', label: 'Aktion' },
      { key: 'details', label: 'Details' },
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aenderungshistorie.csv"');
    res.send(csv);
  }),
);

exportRouter.get(
  '/export/customers.csv',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT first_name, last_name, TO_CHAR(birth_date, 'DD.MM.YYYY') AS birth_date, phone, address, diagnosis,
              emergency_contact_name, emergency_contact_phone, TO_CHAR(admission_date, 'DD.MM.YYYY') AS admission_date, active
       FROM customers ORDER BY last_name, first_name`,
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
    res.setHeader('Content-Disposition', 'attachment; filename="customeren.csv"');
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
              r.last_name || ', ' || r.first_name AS customer,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100) AS amount_gross
       FROM invoices i LEFT JOIN customers r ON r.id = i.customer_id
       ORDER BY i.issue_date DESC`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'invoice_number', label: 'Rechnungsnummer' },
      { key: 'issue_date', label: 'Ausstellungsdatum' },
      { key: 'due_date', label: 'Fälligkeitsdatum' },
      { key: 'status', label: 'Status' },
      { key: 'customer', label: 'Kunde/in' },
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
              r.last_name || ', ' || r.first_name AS customer,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) AS amount_net,
              i.tax_rate,
              COALESCE((SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = i.id), 0) * (1 + i.tax_rate / 100) AS amount_gross
       FROM invoices i LEFT JOIN customers r ON r.id = i.customer_id
       ORDER BY i.issue_date DESC`,
    );
    const csv = toCsv(rows as Record<string, unknown>[], [
      { key: 'invoice_number', label: 'Belegnummer' },
      { key: 'issue_date', label: 'Belegdatum' },
      { key: 'due_date', label: 'Fälligkeitsdatum' },
      { key: 'status', label: 'Status' },
      { key: 'customer', label: 'Zahlungsverpflichteter' },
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
  requirePermission('audit'),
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
  requirePermission('settings'),
  asyncHandler(async (_req, res) => {
    res.json(await createBackupData());
  }),
);

exportRouter.get(
  '/backup/list',
  requireAuth,
  requirePermission('settings'),
  asyncHandler(async (_req, res) => {
    res.json(await listBackups());
  }),
);

exportRouter.get(
  '/backup/status',
  requireAuth,
  requirePermission('settings'),
  asyncHandler(async (_req, res) => {
    res.json(await getBackupStatus());
  }),
);

exportRouter.put(
  '/settings/auto-backup',
  requireAuth,
  requirePermission('settings'),
  asyncHandler(async (req, res) => {
    const enabled = req.body?.enabled === true;
    await setAutoBackupEnabled(enabled);
    res.json({ auto_enabled: enabled });
  }),
);

exportRouter.get(
  '/backup/file/:name',
  requireAuth,
  requirePermission('settings'),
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
  requirePermission('settings'),
  asyncHandler(async (_req, res) => {
    res.json({ backup_dir: await getBackupDir() });
  }),
);

exportRouter.put(
  '/settings/backup-dir',
  requireAuth,
  requirePermission('settings'),
  asyncHandler(async (req, res) => {
    const dir = String(req.body?.backup_dir ?? '').trim();
    if (!dir) throw new HttpError(400, 'Bitte einen Ordner angeben.');
    const programDir = process.env.PFLEGERP_PROGRAM_DIR;
    if (programDir) {
      const relative = path.relative(path.resolve(programDir), path.resolve(dir));
      if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
        throw new HttpError(400, 'Der Backup-Ordner darf nicht im Programmordner liegen.');
      }
    }
    fs.mkdirSync(dir, { recursive: true });
    await setSetting('backup_dir', dir);
    res.json({ backup_dir: dir });
  }),
);

const DELETE_ORDER = [
  'sessions',
  'customer_history',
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
  'admission_checklist',
  'messages',
  'assets',
  'visitors',
  'activities',
  'customer_custom_fields',
  'discharge_checklist',
  'notes',
  'customers',
  'audit_log',
  'users',
];

const INSERT_ORDER = [
  'customers',
  'users',
  'notes',
  'customer_history',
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
  'admission_checklist',
  'messages',
  'assets',
  'visitors',
  'activities',
  'customer_custom_fields',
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
  requirePermission('settings'),
  asyncHandler(async (req, res) => {
    const data = req.body?.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new HttpError(400, 'Ungültiges Backup-Format.');
    }
    await restoreBackup(data as Record<string, unknown[]>);
    res.json({ ok: true });
  }),
);

const SELECTABLE_TABLES = new Set<string>([...BACKUP_TABLES, 'attachments']);

exportRouter.post(
  '/backup/restore-selected',
  requireAuth,
  requirePermission('settings'),
  asyncHandler(async (req, res) => {
    const data = req.body?.data;
    const tables = req.body?.tables;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new HttpError(400, 'Ungültiges Backup-Format.');
    }
    if (
      !Array.isArray(tables) ||
      tables.length === 0 ||
      tables.some((table) => typeof table !== 'string' || !SELECTABLE_TABLES.has(table))
    ) {
      throw new HttpError(400, 'Bitte wähle mindestens einen gültigen Datenbereich aus.');
    }
    const selected = [...new Set(tables as string[])];
    const client: PoolClient = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const table of selected) {
        const rows = Array.isArray(data[table])
          ? (data[table] as Record<string, unknown>[])
          : [];
        for (let row of rows) {
          if (table === 'attachments' && row.file_data_base64) {
            row = { ...row, file_data: Buffer.from(String(row.file_data_base64), 'base64') };
            delete row.file_data_base64;
          }
          const keys = Object.keys(row);
          if (keys.length === 0) continue;
          const values = keys.map((key) => row[key]);
          if (keys.includes('id')) {
            const updateKeys = keys.filter((key) => key !== 'id');
            if (updateKeys.length > 0) {
              await client.query(
                `INSERT INTO ${table} (${keys.join(', ')})
                 VALUES (${keys.map((_, index) => `$${index + 1}`).join(', ')})
                 ON CONFLICT (id) DO UPDATE SET ${updateKeys
                   .map((key) => `${key}=EXCLUDED.${key}`)
                   .join(', ')}`,
                values,
              );
            } else {
              await client.query(`INSERT INTO ${table} (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [row.id]);
            }
          } else {
            await client.query(
              `INSERT INTO ${table} (${keys.join(', ')})
               VALUES (${keys.map((_, index) => `$${index + 1}`).join(', ')})`,
              values,
            );
          }
        }
        await client.query(
          `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT COALESCE(MAX(id), 1) FROM ${table}))`,
        );
      }
      await client.query('COMMIT');
      res.json({ ok: true, tables: selected });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }),
);
