-- ============================================================
-- EduMind AI - Database 2: school_finance_db (MySQL)
-- ============================================================

CREATE TABLE IF NOT EXISTS fee_categories (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(80) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS fee_structures (
    fee_structure_id INT AUTO_INCREMENT PRIMARY KEY,
    class_id INT NOT NULL,
    category_id INT NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    CONSTRAINT fk_fee_struct_category FOREIGN KEY (category_id) REFERENCES fee_categories(category_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_fees (
    fee_id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    fee_structure_id INT NOT NULL,
    total_fee DECIMAL(10, 2) NOT NULL,
    paid_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    due_date DATE NOT NULL,
    payment_status ENUM('Paid', 'Partial', 'Pending', 'Overdue') NOT NULL DEFAULT 'Pending',
    CONSTRAINT fk_student_fees_struct FOREIGN KEY (fee_structure_id) REFERENCES fee_structures(fee_structure_id) ON DELETE CASCADE,
    INDEX idx_student_fees_student (student_id),
    INDEX idx_student_fees_status (payment_status)
);

CREATE TABLE IF NOT EXISTS payments (
    payment_id INT AUTO_INCREMENT PRIMARY KEY,
    fee_id INT NOT NULL,
    amount_paid DECIMAL(10, 2) NOT NULL,
    payment_method ENUM('Card', 'Bank Transfer', 'UPI', 'Cash', 'Cheque') NOT NULL,
    payment_date DATE NOT NULL,
    transaction_reference VARCHAR(80) NOT NULL UNIQUE,
    CONSTRAINT fk_payments_fee FOREIGN KEY (fee_id) REFERENCES student_fees(fee_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS discounts (
    discount_id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    discount_amount DECIMAL(10, 2) NOT NULL,
    reason VARCHAR(200) NOT NULL,
    INDEX idx_discounts_student (student_id)
);

CREATE TABLE IF NOT EXISTS faculty_salaries (
    salary_id INT AUTO_INCREMENT PRIMARY KEY,
    teacher_id INT NOT NULL,
    salary_month VARCHAR(7) NOT NULL,
    base_salary DECIMAL(10, 2) NOT NULL,
    allowances DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    deductions DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    net_salary DECIMAL(10, 2) NOT NULL,
    paid_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    payment_date DATE NULL,
    payment_status ENUM('Paid', 'Partial', 'Pending', 'Overdue') NOT NULL DEFAULT 'Pending',
    payment_method ENUM('Bank Transfer', 'Cheque', 'UPI', 'Cash') NULL,
    transaction_reference VARCHAR(80) NULL UNIQUE,
    INDEX idx_faculty_salaries_teacher (teacher_id),
    INDEX idx_faculty_salaries_month (salary_month),
    INDEX idx_faculty_salaries_status (payment_status)
);
