-- THETAVEGA task notifications (additive, non-destructive migration).
-- Each new task emits one durable notification in the SAME transaction as the task.
CREATE TABLE IF NOT EXISTS user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  task_id UUID REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'TASK_ASSIGNED',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS user_notifications_user_recent_idx
  ON user_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_notifications_unread_idx
  ON user_notifications (user_id, created_at DESC) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS user_push_tokens (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('android','ios')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_push_tokens_user_id_idx ON user_push_tokens (user_id);

CREATE OR REPLACE FUNCTION notify_when_task_created()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO user_notifications(user_id, actor_id, task_id, kind, title, body)
  VALUES (
    NEW.assigned_to, NEW.assigned_by, NEW.id, 'TASK_ASSIGNED',
    'New task assigned', 'You have a new task: ' || LEFT(COALESCE(NEW.title,'Untitled task'), 180)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tasks_insert_notify_employee'
                 AND tgrelid = 'tasks'::regclass AND NOT tgisinternal) THEN
    CREATE TRIGGER tasks_insert_notify_employee
    AFTER INSERT ON tasks
    FOR EACH ROW EXECUTE FUNCTION notify_when_task_created();
  END IF;
END $$;
