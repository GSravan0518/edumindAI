-- ============================================================
-- Non-Destructive Migration 004: Multi-Academic-Year Support
-- Target DB: school_attendance_db (PostgreSQL)
-- Preserves all existing tables, primary keys, columns, and records.
-- ============================================================

BEGIN;

-- 1. Canonical academic-year registry (synchronized IDs & date ranges)
CREATE TABLE IF NOT EXISTS academic_years (
    academic_year_id INT PRIMARY KEY,
    year_name VARCHAR(20) NOT NULL UNIQUE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('Completed', 'Active', 'Upcoming')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (end_date > start_date)
);

INSERT INTO academic_years (academic_year_id, year_name, start_date, end_date, status)
VALUES
    (1, '2024-2025', '2024-08-01', '2025-07-31', 'Completed'),
    (2, '2025-2026', '2025-08-01', '2026-07-31', 'Completed'),
    (3, '2026-2027', '2026-08-01', '2027-07-31', 'Active'),
    (4, '2027-2028', '2027-08-01', '2028-07-31', 'Upcoming')
ON CONFLICT (academic_year_id) DO NOTHING;

-- 2. Nullable academic_year_id columns
ALTER TABLE attendance_sessions
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE student_attendance
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE teacher_attendance
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE leave_requests
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

-- 3. Backfill using configured academic-year start/end dates (not calendar year)
UPDATE attendance_sessions s
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE s.attendance_date BETWEEN ay.start_date AND ay.end_date
  AND s.academic_year_id IS NULL;

UPDATE student_attendance sa
SET academic_year_id = s.academic_year_id
FROM attendance_sessions s
WHERE sa.session_id = s.session_id
  AND sa.academic_year_id IS NULL
  AND s.academic_year_id IS NOT NULL;

UPDATE teacher_attendance ta
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE ta.attendance_date BETWEEN ay.start_date AND ay.end_date
  AND ta.academic_year_id IS NULL;

-- Only assign leave_requests when start_date and end_date fall cleanly within one academic year
UPDATE leave_requests lr
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE lr.start_date >= ay.start_date
  AND lr.end_date <= ay.end_date
  AND lr.academic_year_id IS NULL;

-- 4. Indexes for year-scoped attendance queries
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_year_date ON attendance_sessions(academic_year_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_student_attendance_year ON student_attendance(academic_year_id, student_id);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_year ON teacher_attendance(academic_year_id, teacher_id);
CREATE INDEX IF NOT EXISTS idx_leave_requests_year ON leave_requests(academic_year_id);

-- 5. Grant permissions to application user
GRANT SELECT, INSERT, UPDATE, DELETE ON academic_years TO attendance_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO attendance_user;

COMMIT;
