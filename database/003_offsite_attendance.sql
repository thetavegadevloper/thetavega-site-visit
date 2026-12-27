-- Additive v1.6 attendance migration; existing data remains ON_SITE / NOT_REQUIRED.
-- A site can be NULL for employees checking in remotely without a fixed assignment.
ALTER TABLE attendance ALTER COLUMN site_id DROP NOT NULL;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS location_type TEXT NOT NULL DEFAULT 'ON_SITE' CHECK (location_type IN ('ON_SITE','OFF_SITE','REMOTE'));
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS distance_m DOUBLE PRECISION CHECK (distance_m IS NULL OR distance_m>=0);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS allowed_radius_m INTEGER;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS location_note TEXT NOT NULL DEFAULT '';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (review_status IN ('NOT_REQUIRED','PENDING','APPROVED','REJECTED'));
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_attendance_review ON attendance(review_status,check_in_at DESC);
