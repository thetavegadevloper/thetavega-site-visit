-- v1.7: department and designation lookup masters. Preserve all existing users and historic values.
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS designations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Seed common choices; existing values remain valid and are included in the masters.
INSERT INTO departments(name) VALUES
 ('Production'),('Maintenance'),('Quality'),('Engineering'),('Human Resources'),
 ('Administration'),('IT'),('Operations'),('Finance'),('Sales'),('Other')
ON CONFLICT(name) DO NOTHING;
INSERT INTO designations(name) VALUES
 ('Employee'),('Manager'),('HR'),('Admin'),('Super Admin'),('Supervisor'),
 ('Engineer'),('Technician'),('Operator'),('Executive'),('Intern')
ON CONFLICT(name) DO NOTHING;
INSERT INTO departments(name)
 SELECT DISTINCT ON (LOWER(BTRIM(u.department))) BTRIM(u.department)
 FROM users u
 WHERE BTRIM(u.department) <> ''
 AND NOT EXISTS (SELECT 1 FROM departments d WHERE LOWER(d.name)=LOWER(BTRIM(u.department)))
 ORDER BY LOWER(BTRIM(u.department)), BTRIM(u.department)
ON CONFLICT(name) DO NOTHING;
INSERT INTO designations(name)
 SELECT DISTINCT ON (LOWER(BTRIM(u.designation))) BTRIM(u.designation)
 FROM users u
 WHERE BTRIM(u.designation) <> ''
 AND NOT EXISTS (SELECT 1 FROM designations d WHERE LOWER(d.name)=LOWER(BTRIM(u.designation)))
 ORDER BY LOWER(BTRIM(u.designation)), BTRIM(u.designation)
ON CONFLICT(name) DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_lower_name ON departments(LOWER(name));
CREATE UNIQUE INDEX IF NOT EXISTS idx_designations_lower_name ON designations(LOWER(name));
-- Emergency contact columns are retained for historical records, but no longer collected/required.
-- Employee codes are allocated by PostgreSQL, not entered by new registrants.
-- Sequence value is deliberately higher than common older hand-entered codes.
CREATE SEQUENCE IF NOT EXISTS employee_code_seq START WITH 10001;
-- Existing registered codes remain unchanged. PostgreSQL sequences are concurrency-safe.

SELECT setval('employee_code_seq', GREATEST(
 (SELECT last_value FROM employee_code_seq),
 COALESCE((SELECT MAX(CAST(SUBSTRING(employee_code FROM '^TV-([0-9]+)$') AS BIGINT)) FROM users),0)
), true);
