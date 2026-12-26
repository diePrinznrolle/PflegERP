import { Router } from 'express';
import { requireAuth } from '../auth';
import { query } from '../db';
import { asyncHandler, HttpError } from '../http';

export const importRouter = Router();

importRouter.use(requireAuth);

interface CsvColumn {
  header: string;
  key: string;
  required?: boolean;
  date?: boolean;
  bool?: boolean;
}

const COLUMNS: CsvColumn[] = [
  { header: 'Vorname', key: 'first_name', required: true },
  { header: 'Nachname', key: 'last_name', required: true },
  { header: 'Geburtsdatum', key: 'birth_date', date: true },
  { header: 'Telefon', key: 'phone' },
  { header: 'Adresse', key: 'address' },
  { header: 'Diagnose', key: 'diagnosis' },
  { header: 'Notfallkontakt', key: 'emergency_contact_name' },
  { header: 'Notfalltelefon', key: 'emergency_contact_phone' },
  { header: 'Aufnahmedatum', key: 'admission_date', date: true },
  { header: 'Aktiv', key: 'active', bool: true },
];

const STAFF_COLUMNS: CsvColumn[] = [
  { header: 'Vorname', key: 'first_name', required: true },
  { header: 'Nachname', key: 'last_name', required: true },
  { header: 'Position', key: 'position' },
  { header: 'Telefon', key: 'phone' },
  { header: 'E-Mail', key: 'email' },
  { header: 'Eintrittsdatum', key: 'hire_date', date: true },
  { header: 'Urlaubstage', key: 'vacation_days' },
  { header: 'Aktiv', key: 'active', bool: true },
];

function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ';') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

function parseDateDe(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${yearText}-${monthText.padStart(2, '0')}-${dayText.padStart(2, '0')}`;
}

interface ImportResult {
  rows: Record<string, unknown>[];
  errors: string[];
}

function parseResidentsCsv(csv: string): ImportResult {
  const table = parseCsv(csv);
  if (table.length < 2) throw new HttpError(400, 'Die CSV enthält keine Datenzeilen.');
  const header = table[0].map((cell) => cell.trim());
  for (const column of COLUMNS) {
    if (!header.includes(column.header)) {
      throw new HttpError(400, `Die Spalte '${column.header}' fehlt in der CSV.`);
    }
  }
  const rows: Record<string, unknown>[] = [];
  const errors: string[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i];
    const row: Record<string, unknown> = {};
    let lineError: string | null = null;
    for (const column of COLUMNS) {
      const index = header.indexOf(column.header);
      const raw = index >= 0 ? (cells[index] ?? '').trim() : '';
      if (column.required && !raw) {
        lineError = `Zeile ${i + 1}: '${column.header}' fehlt`;
        break;
      }
      if (!raw) {
        row[column.key] = null;
        continue;
      }
      if (column.date) {
        const parsed = parseDateDe(raw);
        if (!parsed) {
          lineError = `Zeile ${i + 1}: '${column.header}' ist ungültig (TT.MM.JJJJ erwartet)`;
          break;
        }
        row[column.key] = parsed;
      } else if (column.bool) {
        row[column.key] = ['true', 'ja', '1', 'x', 'yes'].includes(raw.toLowerCase());
      } else {
        row[column.key] = raw;
      }
    }
    if (lineError) {
      errors.push(lineError);
    } else {
      rows.push(row);
    }
  }
  return { rows, errors };
}

function parseStaffCsv(csv: string): ImportResult {
  const table = parseCsv(csv);
  if (table.length < 2) throw new HttpError(400, 'Die CSV enthält keine Datenzeilen.');
  const header = table[0].map((cell) => cell.trim());
  for (const column of STAFF_COLUMNS) {
    if (!header.includes(column.header)) throw new HttpError(400, `Die Spalte '${column.header}' fehlt in der CSV.`);
  }
  const rows: Record<string, unknown>[] = [];
  const errors: string[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i];
    const row: Record<string, unknown> = {};
    let lineError: string | null = null;
    for (const column of STAFF_COLUMNS) {
      const index = header.indexOf(column.header);
      const raw = index >= 0 ? (cells[index] ?? '').trim() : '';
      if (column.required && !raw) {
        lineError = `Zeile ${i + 1}: '${column.header}' fehlt`;
        break;
      }
      if (!raw) {
        row[column.key] = null;
        continue;
      }
      if (column.date) {
        const parsed = parseDateDe(raw);
        if (!parsed) {
          lineError = `Zeile ${i + 1}: '${column.header}' ist ungültig (TT.MM.JJJJ erwartet)`;
          break;
        }
        row[column.key] = parsed;
      } else if (column.bool) {
        row[column.key] = ['true', 'ja', '1', 'x', 'yes'].includes(raw.toLowerCase());
      } else if (column.key === 'vacation_days') {
        row[column.key] = Number(raw);
      } else {
        row[column.key] = raw;
      }
    }
    if (lineError) errors.push(lineError);
    else rows.push(row);
  }
  return { rows, errors };
}

importRouter.post(
  '/staff/preview',
  asyncHandler(async (req, res) => {
    res.json(parseStaffCsv(String(req.body?.csv ?? '')));
  }),
);

importRouter.post(
  '/staff/confirm',
  asyncHandler(async (req, res) => {
    const { rows, errors } = parseStaffCsv(String(req.body?.csv ?? ''));
    let imported = 0;
    for (const row of rows) {
      if (row.active === null || row.active === undefined) row.active = true;
      if (row.vacation_days === null || row.vacation_days === undefined || Number.isNaN(Number(row.vacation_days))) {
        row.vacation_days = 30;
      }
      const existing = await query(
        `SELECT id FROM staff WHERE first_name = $1 AND last_name = $2
         AND hire_date IS NOT DISTINCT FROM $3`,
        [row.first_name, row.last_name, row.hire_date ?? null],
      );
      if (existing.length > 0) {
        errors.push(`${row.first_name} ${row.last_name}: Bereits vorhanden, übersprungen`);
        continue;
      }
      const keys = Object.keys(row);
      await query(
        `INSERT INTO staff (${keys.join(', ')})
         VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        keys.map((key) => row[key]),
      );
      imported += 1;
    }
    res.json({ imported, errors });
  }),
);

importRouter.post(
  '/residents/preview',
  asyncHandler(async (req, res) => {
    res.json(parseResidentsCsv(String(req.body?.csv ?? '')));
  }),
);

importRouter.post(
  '/residents/confirm',
  asyncHandler(async (req, res) => {
    const { rows, errors } = parseResidentsCsv(String(req.body?.csv ?? ''));
    let imported = 0;
    for (const row of rows) {
      if (row.active === null || row.active === undefined) row.active = true;
      const existing = await query(
        `SELECT id FROM residents WHERE first_name = $1 AND last_name = $2
         AND (birth_date IS NOT DISTINCT FROM $3)`,
        [row.first_name, row.last_name, row.birth_date ?? null],
      );
      if (existing.length > 0) {
        errors.push(`${row.first_name} ${row.last_name}: Bereits vorhanden, übersprungen`);
        continue;
      }
      const keys = Object.keys(row);
      await query(
        `INSERT INTO residents (${keys.join(', ')})
         VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        keys.map((key) => row[key]),
      );
      imported += 1;
    }
    res.json({ imported, errors });
  }),
);
