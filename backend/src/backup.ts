import fs from 'node:fs';
import path from 'node:path';
import { query } from './db';
import { getSetting, setSetting } from './settings';

export const BACKUP_DIR =
  process.env.PFLEGERP_BACKUP_DIR ||
  (process.env.PFLEGERP_DATA_DIR
    ? path.join(process.env.PFLEGERP_DATA_DIR, 'backups')
    : path.join(__dirname, '..', 'data', 'backups'));

export const AUTO_BACKUP_KEEP = 5;

export async function getBackupDir(): Promise<string> {
  return (await getSetting('backup_dir')) || BACKUP_DIR;
}

export async function getAutoBackupEnabled(): Promise<boolean> {
  return (await getSetting('auto_backup_enabled')) !== 'false';
}

export async function setAutoBackupEnabled(enabled: boolean): Promise<void> {
  await setSetting('auto_backup_enabled', enabled ? 'true' : 'false');
}

export async function getBackupStatus(): Promise<Record<string, unknown>> {
  const [files, autoEnabled] = await Promise.all([listBackups(), getAutoBackupEnabled()]);
  const last = files[0];
  const reminder = !last || Date.now() - new Date(last.created_at).getTime() > 2 * 86400000;
  return {
    auto_enabled: autoEnabled,
    last_backup_at: last?.created_at ?? null,
    reminder,
  };
}

export const BACKUP_TABLES = [
  'users',
  'customers',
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
  'customer_history',
  'vital_signs',
  'absences',
  'admission_checklist',
  'messages',
  'assets',
  'visitors',
  'activities',
  'customer_custom_fields',
  'discharge_checklist',
  'notes',
];

const DATE_COLUMNS: Record<string, string[]> = {
  customers: ['birth_date', 'admission_date'],
  staff: ['hire_date'],
  shifts: ['shift_date', 'end_date'],
  documentation_entries: ['entry_date'],
  invoices: ['issue_date', 'due_date', 'delivery_date'],
  qm_goals: ['target_date'],
  qm_measures: ['due_date'],
  qm_audits: ['audit_date'],
  tasks: ['due_date'],
  vital_signs: ['measured_at'],
  absences: ['start_date', 'end_date'],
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

export async function createBackupData(): Promise<Record<string, unknown>> {
  const data: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    const rows = await query(`SELECT * FROM ${table}`);
    data[table] = normalizeRows(table, rows as Record<string, unknown>[]);
  }
  const attachmentRows = await query(
    `SELECT id, customer_id, file_name, file_type, uploaded_by, created_at, encode(file_data, 'base64') AS file_data_base64
     FROM attachments`,
  );
  data['attachments'] = attachmentRows as Record<string, unknown>[];
  return { version: 1, created_at: new Date().toISOString(), data };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function localDateStamp(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function backupFileName(date = new Date()): string {
  return `pflegerp-backup-${localDateStamp(date)}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}.json`;
}

export interface BackupFileInfo {
  name: string;
  created_at: string;
  size: number;
}

export async function listBackups(): Promise<BackupFileInfo[]> {
  const dir = await getBackupDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('pflegerp-backup-') && name.endsWith('.json'))
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, created_at: stat.mtime.toISOString(), size: stat.size };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

export async function writeAutoBackup(): Promise<string> {
  const data = await createBackupData();
  const dir = await getBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, backupFileName());
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  const files = await listBackups();
  for (const old of files.slice(AUTO_BACKUP_KEEP)) {
    fs.unlinkSync(path.join(dir, old.name));
  }
  return filePath;
}

let autoBackupRunning = false;

export async function runAutoBackupIfDue(): Promise<void> {
  if (autoBackupRunning) return;
  autoBackupRunning = true;
  try {
    if (!(await getAutoBackupEnabled())) return;
    const files = await listBackups();
    const today = localDateStamp();
    if (!files.some((file) => file.name.includes(today))) {
      await writeAutoBackup();
      console.log('Automatisches Backup erstellt.');
    }
  } catch (error) {
    console.error('Automatisches Backup fehlgeschlagen:', error);
  } finally {
    autoBackupRunning = false;
  }
}

export function startAutoBackup(): void {
  void runAutoBackupIfDue();
  setInterval(() => {
    void runAutoBackupIfDue();
  }, 24 * 60 * 60 * 1000).unref();
}
