-- ============================================================
-- Non-Destructive Migration 002: Scholarships (school_finance_db)
-- Preserves all existing tables, primary keys, and records.
-- ============================================================

CREATE TABLE IF NOT EXISTS scholarship_programs (
    program_id INT AUTO_INCREMENT PRIMARY KEY,
    program_name VARCHAR(120) NOT NULL UNIQUE,
    min_average_marks DECIMAL(5,2) NOT NULL DEFAULT 85.00,
    min_attendance_pct DECIMAL(5,2) NOT NULL DEFAULT 90.00,
    award_amount DECIMAL(10,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS scholarship_awards (
    award_id INT AUTO_INCREMENT PRIMARY KEY,
    program_id INT NOT NULL,
    student_id INT NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    status ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
    awarded_date DATE NULL,
    CONSTRAINT fk_scholarship_program FOREIGN KEY (program_id) REFERENCES scholarship_programs(program_id) ON DELETE CASCADE,
    INDEX idx_scholarship_student (student_id)
);

INSERT IGNORE INTO scholarship_programs (program_id, program_name, min_average_marks, min_attendance_pct, award_amount) VALUES
(1, 'STEM Merit Scholarship',       90.00, 92.00, 500.00),
(2, 'Academic Excellence Grant',    85.00, 88.00, 350.00),
(3, 'Need-Based Tuition Assistance', 70.00, 85.00, 400.00);

INSERT IGNORE INTO scholarship_awards (award_id, program_id, student_id, academic_year, status, awarded_date) VALUES
(1, 1, 1,  '2026-2027', 'Approved', '2026-09-01'),
(2, 1, 6,  '2026-2027', 'Approved', '2026-09-01'),
(3, 2, 10, '2026-2027', 'Approved', '2026-09-10'),
(4, 3, 14, '2026-2027', 'Pending',  NULL);
