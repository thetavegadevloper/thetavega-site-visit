-- Safe additive migration: does not remove existing projects, tasks or users.
CREATE TABLE IF NOT EXISTS project_employees (
 project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 assigned_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY (project_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_employees_user ON project_employees(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id,status);
