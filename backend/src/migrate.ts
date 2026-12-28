import { pool } from './db';
import { documentationTemplates } from './templates';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  birth_date DATE,
  address TEXT,
  phone TEXT,
  diagnosis TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  admission_date DATE,
  notes TEXT,
  allergies TEXT,
  emergency_notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMP,
  deleted_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  position TEXT,
  phone TEXT,
  email TEXT,
  hire_date DATE,
  vacation_days INTEGER NOT NULL DEFAULT 30,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  shift_date DATE NOT NULL,
  end_date DATE,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  shift_type TEXT NOT NULL DEFAULT 'FRUEH',
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vital_signs (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  measured_at DATE NOT NULL DEFAULT CURRENT_DATE,
  blood_pressure_systolic INTEGER,
  blood_pressure_diastolic INTEGER,
  pulse INTEGER,
  temperature NUMERIC(4,1),
  weight NUMERIC(5,2),
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS absences (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'URLAUB' CHECK (type IN ('URLAUB', 'KRANK', 'FORTBILDUNG', 'SONSTIGES')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vital_signs_customer ON vital_signs(customer_id);
CREATE INDEX IF NOT EXISTS idx_absences_staff ON absences(staff_id);

CREATE TABLE IF NOT EXISTS documentation_entries (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  entry_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('PFLEGEVERLAUF', 'MEDIKATION', 'HYGIENE', 'BEOBACHTUNG', 'SONSTIGES')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL UNIQUE,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  delivery_date DATE,
  supplier_name TEXT,
  supplier_address TEXT,
  supplier_tax_id TEXT,
  supplier_vat_id TEXT,
  supplier_phone TEXT,
  supplier_email TEXT,
  supplier_bank_name TEXT,
  supplier_iban TEXT,
  supplier_bic TEXT,
  recipient_name TEXT,
  recipient_address TEXT,
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 19,
  status TEXT NOT NULL DEFAULT 'OFFEN' CHECK (status IN ('ENTWURF', 'OFFEN', 'BEZAHLT', 'STORNIERT')),
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS qm_goals (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  responsible_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  target_date DATE,
  status TEXT NOT NULL DEFAULT 'OFFEN' CHECK (status IN ('OFFEN', 'IN_ARBEIT', 'ERREICHT')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qm_measures (
  id SERIAL PRIMARY KEY,
  goal_id INTEGER REFERENCES qm_goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'OFFEN' CHECK (status IN ('OFFEN', 'IN_ARBEIT', 'ERLEDIGT')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qm_audits (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  audit_date DATE NOT NULL,
  auditor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  result TEXT NOT NULL DEFAULT 'NICHT_BEWERTET' CHECK (result IN ('NICHT_BEWERTET', 'BESTANDEN', 'NICHT_BESTANDEN')),
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qm_audit_items (
  id SERIAL PRIMARY KEY,
  audit_id INTEGER NOT NULL REFERENCES qm_audits(id) ON DELETE CASCADE,
  item_text TEXT NOT NULL,
  checked BOOLEAN NOT NULL DEFAULT FALSE,
  comment TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  user_name TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_history (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  user_id INTEGER,
  user_name TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attachments (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_type TEXT,
  file_data BYTEA NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS documentation_templates (
  id SERIAL PRIMARY KEY,
  template_key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'OFFEN' CHECK (status IN ('OFFEN', 'ERLEDIGT')),
  repeat_interval TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  allowed BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (role, permission)
);

CREATE TABLE IF NOT EXISTS invoice_counters (
  year INTEGER PRIMARY KEY,
  last_sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admission_checklist (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, item)
);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recipient_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'SONSTIGES',
  assigned_to_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS visitors (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  visitor_name TEXT NOT NULL,
  visit_date DATE NOT NULL,
  purpose TEXT,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activities (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  activity_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  location TEXT,
  note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_custom_fields (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, label)
);

CREATE TABLE IF NOT EXISTS discharge_checklist (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, item)
);

CREATE TABLE IF NOT EXISTS notes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_log (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  sent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  sent_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (kind, ref_id, sent_on)
);

CREATE INDEX IF NOT EXISTS idx_shifts_staff ON shifts(staff_id);
CREATE INDEX IF NOT EXISTS idx_shifts_date ON shifts(shift_date);
CREATE INDEX IF NOT EXISTS idx_documentation_customer ON documentation_entries(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_qm_measures_goal ON qm_measures(goal_id);
CREATE INDEX IF NOT EXISTS idx_qm_audit_items_audit ON qm_audit_items(audit_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS allergies TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS emergency_notes TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS vacation_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS end_date DATE;
UPDATE shifts SET end_date = shift_date WHERE end_date IS NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_date DATE;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_name TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_address TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_tax_id TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_vat_id TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_phone TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_email TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_bank_name TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_iban TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS supplier_bic TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS recipient_name TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS recipient_address TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repeat_interval TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'NORMAL';
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_repeat_interval_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_repeat_interval_check CHECK (repeat_interval IS NULL OR repeat_interval IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'));
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_priority_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_priority_check CHECK (priority IN ('NIEDRIG', 'NORMAL', 'HOCH', 'DRINGEND'));
CREATE INDEX IF NOT EXISTS idx_customer_history_customer ON customer_history(customer_id);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET active = FALSE WHERE role NOT IN ('GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE');
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role NOT IN ('GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE'));
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('GESCHAEFTSFUEHRUNG', 'VERWALTUNG', 'PFLEGE')) NOT VALID;`;

// Alle Tabellen, die eine Kunden-ID-Spalte haben können (alte + neue Namen)
const CUSTOMER_ID_TABLES = [
  'vital_signs',
  'documentation_entries',
  'invoices',
  'resident_history',
  'patient_history',
  'customer_history',
  'attachments',
  'tasks',
  'admission_checklist',
  'visitors',
  'resident_custom_fields',
  'patient_custom_fields',
  'customer_custom_fields',
  'discharge_checklist',
] as const;

// Tabellen-Umbenennungen: jeder alte Name → neuer Name
const TABLE_RENAMES = [
  { oldNames: ['residents', 'patients'], newName: 'customers' },
  { oldNames: ['resident_history', 'patient_history'], newName: 'customer_history' },
  { oldNames: ['resident_custom_fields', 'patient_custom_fields'], newName: 'customer_custom_fields' },
] as const;

async function renameCustomerIdColumns(): Promise<void> {
  for (const table of CUSTOMER_ID_TABLES) {
    for (const oldColumn of ['resident_id', 'patient_id']) {
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = '${table}'
              AND column_name = '${oldColumn}'
          ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = '${table}'
              AND column_name = 'customer_id'
          ) THEN
            ALTER TABLE ${table} RENAME COLUMN ${oldColumn} TO customer_id;
          END IF;
        END $$;
      `);
    }
  }
}

async function renameCustomerTables(): Promise<void> {
  for (const { oldNames, newName } of TABLE_RENAMES) {
    for (const oldName of oldNames) {
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = current_schema() AND table_name = '${oldName}'
          ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = current_schema() AND table_name = '${newName}'
          ) THEN
            ALTER TABLE ${oldName} RENAME TO ${newName};
          END IF;
        END $$;
      `);
    }
  }
}

export async function runMigrations(): Promise<void> {
  await renameCustomerIdColumns();
  await renameCustomerTables();
  await pool.query(SCHEMA_SQL);
  await pool.query("DELETE FROM customers WHERE deleted_at < NOW() - INTERVAL '30 days'");
  for (const template of documentationTemplates) {
    await pool.query(
      `INSERT INTO documentation_templates (template_key, category, title, content, is_custom)
       VALUES ($1, $2, $3, $4, FALSE) ON CONFLICT (template_key) DO NOTHING`,
      [template.id, template.category, template.title, template.content],
    );
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log('PflegERP-Datenbankschema ist aktuell.');
      return pool.end();
    })
    .catch((error) => {
      console.error('Migration fehlgeschlagen:', error);
      process.exit(1);
    });
}
