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
