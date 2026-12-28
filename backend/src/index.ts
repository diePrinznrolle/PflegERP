import express, { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { config } from './config';
import { pool } from './db';
import { HttpError } from './http';
import { runMigrations } from './migrate';
import { requireAuth } from './auth';
import { authorizeRequest } from './permissions';
import { authRouter } from './routes/auth';
import { dashboardRouter } from './routes/dashboard';
import { documentationRouter } from './routes/documentation';
import { invoicesRouter } from './routes/invoices';
import { qmRouter } from './routes/qm';
import { reportsRouter } from './routes/reports';
import { auditRouter } from './routes/audit';
import { exportRouter } from './routes/export';
import { tasksRouter } from './routes/tasks';
import { updatesRouter } from './routes/updates';
import { attachmentsRouter } from './routes/attachments';
import { notificationsRouter, sendReminders } from './routes/reminders';
import { customersRouter } from './routes/customers';
import { staffRouter } from './routes/staff';
import { usersRouter } from './routes/users';
import { vitalSignsRouter } from './routes/vital-signs';
import { absencesRouter } from './routes/absences';
import { importRouter } from './routes/import';
import { admissionRouter } from './routes/admission';
import { searchRouter } from './routes/search';
import {
  activitiesRouter,
  assetsRouter,
  customFieldsRouter,
  dischargeRouter,
  messagesRouter,
  visitorsRouter,
} from './routes/extras';
import { rolesRouter } from './routes/roles';
import { notesRouter } from './routes/notes';
import { startAutoBackup } from './backup';

const app = express();

app.use(express.json({ limit: '15mb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const user = res.locals.user;
      pool
        .query('INSERT INTO audit_log (user_id, user_name, method, path) VALUES ($1, $2, $3, $4)', [
          user?.id ?? null,
          user?.name ?? req.body?.email ?? 'unbekannt',
          req.method,
          req.originalUrl,
        ])
        .catch(() => {});
    });
  }
  next();
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'pflegerp-backend' });
});

app.post('/shutdown', (req, res) => {
  const token = process.env.PFLEGERP_SHUTDOWN_TOKEN;
  if (!token || req.headers['x-pflegerp-shutdown'] !== token) {
    res.sendStatus(403);
    return;
  }
  res.json({ ok: true });
  setTimeout(() => {
    (process as any).emit('pflegerp:shutdown');
  }, 100);
});

const desktopSrc = path.resolve(__dirname, '../../desktop/src');
app.use('/app', express.static(desktopSrc));

app.use('/api/auth', authRouter);
app.use('/api', requireAuth, authorizeRequest);
app.use('/api/users', usersRouter);
app.use('/api/customers', customersRouter);
app.use('/api', staffRouter);
app.use('/api/documentation', documentationRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/qm', qmRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/audit', auditRouter);
app.use('/api', exportRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/attachments', attachmentsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/updates', updatesRouter);
app.use('/api/vital-signs', vitalSignsRouter);
app.use('/api/absences', absencesRouter);
app.use('/api/import', importRouter);
app.use('/api/admission', admissionRouter);
app.use('/api/search', searchRouter);
app.use('/api/assets', assetsRouter);
app.use('/api/visitors', visitorsRouter);
app.use('/api/activities', activitiesRouter);
app.use('/api/messages', messagesRouter);
app.use('/api/custom-fields', customFieldsRouter);
app.use('/api/discharge', dischargeRouter);
app.use('/api/notes', notesRouter);
app.use('/api/roles', rolesRouter);
app.use('/api/dashboard', dashboardRouter);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const dbError = error as { code?: string };
  if (dbError?.code === '23505') {
    res.status(409).json({ error: 'Ein Eintrag mit diesen Daten existiert bereits.' });
    return;
  }
  if (dbError?.code === '23503') {
    res.status(400).json({ error: 'Ein verknüpfter Datensatz fehlt.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Interner Serverfehler.' });
});

runMigrations()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`PflegERP Backend lauscht auf Port ${config.port}`);
      sendReminders().catch((error) => console.error('Erinnerungsversand fehlgeschlagen:', error));
      startAutoBackup();
    });
  })
  .catch((error) => {
    console.error('Datenbankmigration fehlgeschlagen:', error);
    process.exit(1);
  });
