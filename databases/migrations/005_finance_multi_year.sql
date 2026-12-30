-- ============================================================
-- Non-Destructive Migration 005: Multi-Academic-Year Support
-- Target DB: school_finance_db (MySQL 8.x)
-- Preserves all existing tables, primary keys, columns, and records.
-- ============================================================

CREATE TABLE IF NOT EXISTS academic_years (
    academic_year_id INT PRIMARY KEY,
    year_name VARCHAR(20) NOT NULL UNIQUE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status ENUM('Completed', 'Active', 'Upcoming') NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO academic_years (academic_year_id, year_name, start_date, end_date, status) VALUES
(1, '2024-2025', '2024-08-01', '2025-07-31', 'Completed'),
(2, '2025-2026', '2025-08-01', '2026-07-31', 'Completed'),
(3, '2026-2027', '2026-08-01', '2027-07-31', 'Active'),
(4, '2027-2028', '2027-08-01', '2028-07-31', 'Upcoming');

DROP PROCEDURE IF EXISTS sp_apply_finance_multi_year;
DELIMITER $$
CREATE PROCEDURE sp_apply_finance_multi_year()
BEGIN
    -- Add nullable academic_year_id columns if missing
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fee_structures' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE fee_structures ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_fee_structures_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'student_fees' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE student_fees ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_student_fees_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE payments ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_payments_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scholarship_awards' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE scholarship_awards ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_scholarship_awards_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_salaries' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE faculty_salaries ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_faculty_salaries_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'discounts' AND COLUMN_NAME = 'academic_year_id') THEN
        ALTER TABLE discounts ADD COLUMN academic_year_id INT NULL,
            ADD CONSTRAINT fk_discounts_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(academic_year_id);
    END IF;

    -- Supporting indexes
    IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'student_fees' AND INDEX_NAME = 'idx_student_fees_year') THEN
        CREATE INDEX idx_student_fees_year ON student_fees(academic_year_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments' AND INDEX_NAME = 'idx_payments_year') THEN
        CREATE INDEX idx_payments_year ON payments(academic_year_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_salaries' AND INDEX_NAME = 'idx_faculty_salaries_year') THEN
        CREATE INDEX idx_faculty_salaries_year ON faculty_salaries(academic_year_id);
    END IF;
END$$
DELIMITER ;

CALL sp_apply_finance_multi_year();
DROP PROCEDURE IF EXISTS sp_apply_finance_multi_year;

-- Staged backfills (using parent obligation for student_fees and payments!)
UPDATE fee_structures fs
JOIN academic_years ay ON fs.academic_year = ay.year_name
SET fs.academic_year_id = ay.academic_year_id
WHERE fs.academic_year_id IS NULL;

UPDATE student_fees sf
JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
SET sf.academic_year_id = fs.academic_year_id
WHERE sf.academic_year_id IS NULL
  AND fs.academic_year_id IS NOT NULL;

-- Payments inherit academic_year_id from their parent student_fees obligation (never payment_date)
UPDATE payments p
JOIN student_fees sf ON p.fee_id = sf.fee_id
SET p.academic_year_id = sf.academic_year_id
WHERE p.academic_year_id IS NULL
  AND sf.academic_year_id IS NOT NULL;

UPDATE scholarship_awards sa
JOIN academic_years ay ON sa.academic_year = ay.year_name
SET sa.academic_year_id = ay.academic_year_id
WHERE sa.academic_year_id IS NULL;

UPDATE faculty_salaries fs
JOIN academic_years ay
  ON STR_TO_DATE(CONCAT(fs.salary_month, '-01'), '%Y-%m-%d') BETWEEN ay.start_date AND ay.end_date
SET fs.academic_year_id = ay.academic_year_id
WHERE fs.academic_year_id IS NULL;

-- Note: discounts rows remain NULL (unresolved) because discounts lacks a date or year column.
