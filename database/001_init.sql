-- Self-contained Site Visit DB. Existing Payroll DB is not accessed or modified.
CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY,
 employee_code TEXT UNIQUE NOT NULL,
 full_name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 phone TEXT NOT NULL,
 gender TEXT,
 date_of_birth DATE,
 address TEXT NOT NULL DEFAULT '',
 emergency_contact_name TEXT NOT NULL DEFAULT '',
 emergency_contact_phone TEXT NOT NULL DEFAULT '',
 department TEXT NOT NULL DEFAULT '',
 designation TEXT NOT NULL DEFAULT '',
 employment_type TEXT NOT NULL DEFAULT 'FULL_TIME',
 joining_date DATE,
 role TEXT NOT NULL DEFAULT 'EMPLOYEE' CHECK (role IN ('EMPLOYEE','MANAGER','ADMIN','HR','SUPERADMIN')),
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','DISABLED')),
 password_hash TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sites (
 id UUID PRIMARY KEY,
 code TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL,
 address TEXT NOT NULL,
 city TEXT NOT NULL DEFAULT '',
 latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
 longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
 radius_m INTEGER NOT NULL DEFAULT 200 CHECK (radius_m BETWEEN 25 AND 5000),
 active BOOLEAN NOT NULL DEFAULT true,
 created_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS employee_sites (
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 assigned_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY (user_id,site_id)
);
CREATE TABLE IF NOT EXISTS projects (
 id UUID PRIMARY KEY,
 name TEXT NOT NULL,
 code TEXT NOT NULL UNIQUE,
 description TEXT NOT NULL DEFAULT '',
 site_id UUID REFERENCES sites(id),
 active BOOLEAN NOT NULL DEFAULT true,
 created_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tasks (
 id UUID PRIMARY KEY,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 site_id UUID REFERENCES sites(id),
 project_id UUID REFERENCES projects(id),
 assigned_to UUID NOT NULL REFERENCES users(id),
 assigned_by UUID NOT NULL REFERENCES users(id),
 priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH')),
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','IN_PROGRESS','COMPLETED')),
 due_date DATE,
 progress_note TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS task_events (
 id UUID PRIMARY KEY,
 task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 actor_id UUID NOT NULL REFERENCES users(id),
 status TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS attendance (
 id UUID PRIMARY KEY,
 employee_id UUID NOT NULL REFERENCES users(id),
 site_id UUID NOT NULL REFERENCES sites(id),
 work_date DATE NOT NULL,
 check_in_at TIMESTAMPTZ NOT NULL,
 check_in_lat DOUBLE PRECISION NOT NULL,
 check_in_lon DOUBLE PRECISION NOT NULL,
 check_in_accuracy_m DOUBLE PRECISION,
 check_out_at TIMESTAMPTZ,
 check_out_lat DOUBLE PRECISION,
 check_out_lon DOUBLE PRECISION,
 check_out_accuracy_m DOUBLE PRECISION,
 status TEXT NOT NULL DEFAULT 'CHECKED_IN' CHECK (status IN ('CHECKED_IN','COMPLETED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(employee_id,work_date)
);
CREATE TABLE IF NOT EXISTS audit_logs (
 id UUID PRIMARY KEY,
 actor_id UUID REFERENCES users(id),
 action TEXT NOT NULL,
 entity TEXT NOT NULL,
 entity_id TEXT,
 details JSONB NOT NULL DEFAULT '{}'::jsonb,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_assignee ON tasks(assigned_to,status);
CREATE INDEX IF NOT EXISTS idx_attendance_work_date ON attendance(work_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_open_employee ON attendance(employee_id) WHERE check_out_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_task_events_task ON task_events(task_id);
