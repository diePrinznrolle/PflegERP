import { Router } from 'express';
import { requireAuth } from '../auth';
import { query, queryOne } from '../db';
import { asyncHandler, HttpError, required } from '../http';
import { pick, updateRow } from '../util';
import { formatDate, htmlEsc, printLayout, tableHtml } from '../print';

export const staffRouter = Router();

staffRouter.use(requireAuth);

const STAFF_FIELDS = [
  'user_id',
  'first_name',
  'last_name',
  'position',
  'phone',
  'email',
  'hire_date',
  'vacation_days',
  'active',
];

const SHIFT_FIELDS = ['staff_id', 'shift_date', 'end_date', 'start_time', 'end_time', 'shift_type', 'note'];

function dayString(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function daysInclusive(start: string, end: string): number {
  const startMs = new Date(`${start}T00:00:00Z`).getTime();
  const endMs = new Date(`${end}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((endMs - startMs) / 86400000) + 1);
}

staffRouter.get(
  '/staff',
  asyncHandler(async (req, res) => {
    const params: unknown[] = [];
    let where = '';
    if (req.query.q) {
      params.push(`%${String(req.query.q)}%`);
      where = `WHERE first_name ILIKE $1 OR last_name ILIKE $1`;
    }
    const staff = await query<Record<string, any>>(`SELECT * FROM staff ${where} ORDER BY last_name, first_name`, params);
    const year = new Date().getFullYear();
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const absences = await query<Record<string, any>>(
      `SELECT staff_id, start_date, end_date FROM absences
       WHERE type = 'URLAUB' AND start_date <= $1 AND end_date >= $2`,
      [yearEnd, yearStart],
    );
    const usedByStaff: Record<number, number> = {};
    for (const absence of absences) {
      const start = dayString(absence.start_date) < yearStart ? yearStart : dayString(absence.start_date);
      const end = dayString(absence.end_date) > yearEnd ? yearEnd : dayString(absence.end_date);
      if (start > end) continue;
      usedByStaff[Number(absence.staff_id)] = (usedByStaff[Number(absence.staff_id)] || 0) + daysInclusive(start, end);
    }
    res.json(
      staff.map((row) => {
        const used = usedByStaff[Number(row.id)] || 0;
        return {
          ...row,
          used_vacation_days: used,
          vacation_balance: Number(row.vacation_days ?? 30) - used,
        };
      }),
    );
  }),
);

staffRouter.post(
  '/staff',
  asyncHandler(async (req, res) => {
    required(req.body, ['first_name', 'last_name']);
    const data = pick(req.body, STAFF_FIELDS);
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO staff (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

staffRouter.put(
  '/staff/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const updated = await updateRow('staff', id, pick(req.body, STAFF_FIELDS));
    if (!updated) throw new HttpError(404, 'Mitarbeiter/in nicht gefunden.');
    res.json(await queryOne('SELECT * FROM staff WHERE id = $1', [id]));
  }),
);

staffRouter.get(
  '/shifts',
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.query.staff_id) {
      params.push(Number(req.query.staff_id));
      conditions.push(`s.staff_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`COALESCE(s.end_date, s.shift_date) >= $${params.length}`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`s.shift_date <= $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const shifts = await query(
      `SELECT s.*, p.first_name AS staff_first_name, p.last_name AS staff_last_name
       FROM shifts s JOIN staff p ON p.id = s.staff_id
       ${where}
       ORDER BY s.shift_date DESC, s.start_time`,
      params,
    );
    res.json(shifts);
  }),
);

interface ShiftRow {
  id: number;
  first_name: string;
  last_name: string;
  shift_date: Date | string;
  end_date: Date | string | null;
  start_time: string;
  end_time: string;
  shift_type: string;
  note: string | null;
}

const SHIFT_TYPE_LABELS: Record<string, string> = {
  FRUEH: 'Frühschicht',
  SPAET: 'Spätschicht',
  NACHT: 'Nachtschicht',
};

function shiftInterval(shiftDate: unknown, startTime: unknown, endTime: unknown, endDate?: unknown) {
  const startDate = dayString(shiftDate);
  const finalDate = endDate ? dayString(endDate) : startDate;
  const start = new Date(`${startDate}T${String(startTime).slice(0, 5)}:00Z`);
  let end = new Date(`${finalDate}T${String(endTime).slice(0, 5)}:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new HttpError(400, 'Ungültiges Schichtdatum oder ungültige Schichtzeit.');
  }
  if (end <= start && finalDate === startDate) end = new Date(end.getTime() + 86400000);
  if (end <= start) throw new HttpError(400, 'Das Bis-Datum muss nach dem Von-Datum liegen.');
  return { start, end };
}

async function assertNoOverlappingShift(
  staffId: number,
  shiftDate: unknown,
  startTime: unknown,
  endTime: unknown,
  endDate?: unknown,
  excludeId?: number,
): Promise<void> {
  const rows = await query<Record<string, any>>('SELECT * FROM shifts WHERE staff_id = $1', [staffId]);
  const next = shiftInterval(shiftDate, startTime, endTime, endDate);
  for (const row of rows) {
    if (excludeId && Number(row.id) === excludeId) continue;
    const current = shiftInterval(row.shift_date, row.start_time, row.end_time, row.end_date);
    if (next.start < current.end && current.start < next.end) {
      throw new HttpError(409, 'Es gibt bereits eine überschneidende Schicht für diese Person.');
    }
  }
}

function addDays(value: Date | string, days: number): string {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

staffRouter.post(
  '/shifts/copy-week',
  asyncHandler(async (req, res) => {
    required(req.body, ['week_start']);
    const weekStart = String(req.body.week_start);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) throw new HttpError(400, 'Ungültiges Startdatum.');
    const sourceFrom = addDays(weekStart, -7);
    const sourceTo = addDays(weekStart, -1);
    const sourceShifts = await query(
      `SELECT * FROM shifts WHERE shift_date >= $1 AND shift_date <= $2 ORDER BY shift_date, start_time`,
      [sourceFrom, sourceTo],
    );
    let copied = 0;
    for (const shift of sourceShifts) {
      const targetDate = addDays(shift.shift_date as Date | string, 7);
      const targetEndDate = addDays((shift.end_date || shift.shift_date) as Date | string, 7);
      const existing = await queryOne(
        'SELECT id FROM shifts WHERE staff_id = $1 AND shift_date = $2 AND end_date = $3 AND start_time = $4 AND end_time = $5',
        [shift.staff_id, targetDate, targetEndDate, shift.start_time, shift.end_time],
      );
      if (existing) continue;
      try {
        await assertNoOverlappingShift(
          Number(shift.staff_id),
          targetDate,
          shift.start_time,
          shift.end_time,
          targetEndDate,
        );
      } catch (error) {
        if (error instanceof HttpError && error.status === 409) continue;
        throw error;
      }
      await query(
        `INSERT INTO shifts (staff_id, shift_date, end_date, start_time, end_time, shift_type, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [shift.staff_id, targetDate, targetEndDate, shift.start_time, shift.end_time, shift.shift_type, shift.note],
      );
      copied += 1;
    }
    res.json({ copied });
  }),
);

staffRouter.get(
  '/shifts/print',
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
    const shifts = await query(
      `SELECT s.*, p.first_name, p.last_name
       FROM shifts s JOIN staff p ON p.id = s.staff_id
       ${where}
       ORDER BY s.shift_date, s.start_time`,
      params,
    );
    const rows = shifts.map((shift) => [
      formatDate(shift.shift_date),
      formatDate(shift.end_date || shift.shift_date),
      `${shift.last_name}, ${shift.first_name}`,
      String(shift.start_time).slice(0, 5),
      String(shift.end_time).slice(0, 5),
      SHIFT_TYPE_LABELS[String(shift.shift_type)] ?? shift.shift_type,
      shift.note || '–',
    ]);
    const period = req.query.from && req.query.to
      ? `${formatDate(req.query.from)} – ${formatDate(req.query.to)}`
      : 'Gesamter Dienstplan';
    const body = `
      <h1>Dienstplan</h1>
      <p class="muted">${htmlEsc(period)} · Ausdruck aus PflegERP</p>
      ${tableHtml(['Von Datum', 'Bis Datum', 'Mitarbeiter/in', 'Von Uhrzeit', 'Bis Uhrzeit', 'Schicht', 'Notiz / Patient / Adresse'], rows)}
    `;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(printLayout('Dienstplan', body));
  }),
);

function icsEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function icsDatePart(value: Date | string): string {
  if (value instanceof Date) {
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${value.getFullYear()}${pad(value.getMonth() + 1)}${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10).replace(/-/g, '');
}

function icsDateTime(dateValue: Date | string, timeValue: string): string {
  const time = String(timeValue ?? '00:00').slice(0, 5).replace(':', '');
  return `${icsDatePart(dateValue)}T${time}00`;
}

staffRouter.get(
  '/shifts/calendar.ics',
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
    const shifts = await query<ShiftRow>(
      `SELECT s.*, p.first_name, p.last_name
       FROM shifts s JOIN staff p ON p.id = s.staff_id
       ${where}
       ORDER BY s.shift_date, s.start_time`,
      params,
    );
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PflegERP//Dienstplan//DE', 'CALSCALE:GREGORIAN'];
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    for (const shift of shifts) {
      const label = SHIFT_TYPE_LABELS[shift.shift_type] ?? shift.shift_type;
      const interval = shiftInterval(shift.shift_date, shift.start_time, shift.end_time, shift.end_date);
      const start = interval.start.toISOString();
      const end = interval.end.toISOString();
      lines.push(
        'BEGIN:VEVENT',
        `UID:pflegerp-shift-${shift.id}@pflegerp`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsDateTime(start.slice(0, 10), start.slice(11, 16))}`,
        `DTEND:${icsDateTime(end.slice(0, 10), end.slice(11, 16))}`,
        `SUMMARY:${icsEscape(`${shift.first_name} ${shift.last_name} – ${label}`)}`,
        `DESCRIPTION:${icsEscape(shift.note ?? '')}`,
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dienstplan.ics"');
    res.send(lines.join('\r\n'));
  }),
);

staffRouter.post(
  '/shifts',
  asyncHandler(async (req, res) => {
    required(req.body, ['staff_id', 'shift_date', 'start_time', 'end_time']);
    const data = pick(req.body, SHIFT_FIELDS);
    data.end_date = data.end_date || data.shift_date;
    await assertNoOverlappingShift(
      Number(data.staff_id),
      data.shift_date,
      data.start_time,
      data.end_time,
      data.end_date,
    );
    const keys = Object.keys(data);
    const rows = await query(
      `INSERT INTO shifts (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       RETURNING *`,
      keys.map((key) => data[key]),
    );
    res.status(201).json(rows[0]);
  }),
);

staffRouter.put(
  '/shifts/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne<Record<string, any>>('SELECT * FROM shifts WHERE id = $1', [id]);
    if (!existing) throw new HttpError(404, 'Schicht nicht gefunden.');
    const data = pick(req.body, SHIFT_FIELDS);
    data.end_date = data.end_date ?? existing.end_date ?? data.shift_date ?? existing.shift_date;
    await assertNoOverlappingShift(
      Number(data.staff_id ?? existing.staff_id),
      data.shift_date ?? existing.shift_date,
      data.start_time ?? existing.start_time,
      data.end_time ?? existing.end_time,
      data.end_date,
      id,
    );
    const updated = await updateRow('shifts', id, data);
    if (!updated) throw new HttpError(404, 'Schicht nicht gefunden.');
    res.json(await queryOne('SELECT * FROM shifts WHERE id = $1', [id]));
  }),
);

staffRouter.delete(
  '/shifts/:id',
  asyncHandler(async (req, res) => {
    const rows = await query('DELETE FROM shifts WHERE id = $1 RETURNING id', [Number(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, 'Schicht nicht gefunden.');
    res.json({ ok: true });
  }),
);
