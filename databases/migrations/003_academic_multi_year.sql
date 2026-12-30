-- ============================================================
-- Non-Destructive Migration 003: Multi-Academic-Year Support
-- Target DB: school_academic_db (PostgreSQL)
-- Preserves all existing tables, primary keys, columns, and records.
-- ============================================================

BEGIN;

-- 1. Canonical academic-year registry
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

-- 2. Nullable academic_year_id additions on existing academic tables
ALTER TABLE classes
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE exams
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE marks
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE teacher_subjects
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

ALTER TABLE assignments
    ADD COLUMN IF NOT EXISTS academic_year_id INT REFERENCES academic_years(academic_year_id);

-- 3. Staged backfills from verified existing columns/dates
UPDATE classes c
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE c.academic_year = ay.year_name
  AND c.academic_year_id IS NULL;

UPDATE exams e
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE e.academic_year = ay.year_name
  AND e.academic_year_id IS NULL;

UPDATE marks m
SET academic_year_id = e.academic_year_id
FROM exams e
WHERE m.exam_id = e.exam_id
  AND m.academic_year_id IS NULL
  AND e.academic_year_id IS NOT NULL;

UPDATE teacher_subjects ts
SET academic_year_id = c.academic_year_id
FROM classes c
WHERE ts.class_id = c.class_id
  AND ts.academic_year_id IS NULL
  AND c.academic_year_id IS NOT NULL;

UPDATE assignments a
SET academic_year_id = ay.academic_year_id
FROM academic_years ay
WHERE a.due_date BETWEEN ay.start_date AND ay.end_date
  AND a.academic_year_id IS NULL;

-- Allow multi-year teacher_subjects assignments without losing existing rows
ALTER TABLE teacher_subjects
    DROP CONSTRAINT IF EXISTS teacher_subjects_teacher_id_subject_id_class_id_key;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_teacher_subjects_year'
    ) THEN
        ALTER TABLE teacher_subjects
            ADD CONSTRAINT uq_teacher_subjects_year
            UNIQUE (teacher_id, subject_id, class_id, academic_year_id);
    END IF;
END $$;

-- 4. Year-specific student enrollment history (preserves students.student_id PK)
CREATE TABLE IF NOT EXISTS student_enrollments (
    enrollment_id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    academic_year_id INT NOT NULL REFERENCES academic_years(academic_year_id),
    class_id INT NOT NULL REFERENCES classes(class_id),
    section_id INT NOT NULL REFERENCES sections(section_id),
    enrollment_status VARCHAR(20) NOT NULL DEFAULT 'Active'
        CHECK (enrollment_status IN ('Active', 'Promoted', 'Completed', 'Transferred', 'Withdrawn', 'Graduated')),
    enrollment_date DATE NOT NULL,
    withdrawal_date DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (student_id, academic_year_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_active_enrollment
    ON student_enrollments (student_id, academic_year_id)
    WHERE enrollment_status = 'Active';

-- Backfill current 2026-2027 enrollments from students' current class/section
INSERT INTO student_enrollments (
    student_id, academic_year_id, class_id, section_id, enrollment_status, enrollment_date
)
SELECT
    s.student_id,
    c.academic_year_id,
    s.class_id,
    s.section_id,
    'Active',
    s.admission_date
FROM students s
JOIN classes c ON s.class_id = c.class_id
WHERE c.academic_year_id IS NOT NULL
ON CONFLICT (student_id, academic_year_id) DO NOTHING;

-- 5. Student promotion history table (no fabricated 2025-2026 promotions)
CREATE TABLE IF NOT EXISTS student_promotions (
    promotion_id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    from_academic_year_id INT NOT NULL REFERENCES academic_years(academic_year_id),
    to_academic_year_id INT NOT NULL REFERENCES academic_years(academic_year_id),
    from_class_id INT NOT NULL REFERENCES classes(class_id),
    to_class_id INT NOT NULL REFERENCES classes(class_id),
    promotion_status VARCHAR(20) NOT NULL CHECK (promotion_status IN ('Promoted', 'Retained', 'Graduated')),
    promoted_at DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (student_id, from_academic_year_id, to_academic_year_id)
);

-- 6. Supporting indexes for year-scoped queries
CREATE INDEX IF NOT EXISTS idx_classes_academic_year ON classes(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_exams_academic_year ON exams(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_marks_academic_year ON marks(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_teacher_subjects_year ON teacher_subjects(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_assignments_year ON assignments(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_student_enrollments_year_class ON student_enrollments(academic_year_id, class_id, section_id);

-- 7. Grant permissions to application user
GRANT SELECT, INSERT, UPDATE, DELETE ON academic_years, student_enrollments, student_promotions TO academic_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO academic_user;

COMMIT;
