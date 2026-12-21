-- ============================================================
-- EduMind AI - Seed Data: school_finance_db (MySQL)
-- ============================================================

INSERT IGNORE INTO fee_categories (category_id, category_name) VALUES
(1, 'Tuition Fee'),
(2, 'Laboratory Fee'),
(3, 'Library & Tech Fee');

INSERT IGNORE INTO fee_structures (fee_structure_id, class_id, category_id, amount, academic_year) VALUES
(1, 1, 1, 2400.00, '2025-2026'),
(2, 2, 1, 2800.00, '2025-2026'),
(3, 3, 1, 3200.00, '2025-2026'),
(4, 3, 2, 400.00,  '2025-2026');

-- Student Fees (Students 3, 7, 12, 11, 14 have Pending/Partial/Overdue fees)
INSERT IGNORE INTO student_fees (fee_id, student_id, fee_structure_id, total_fee, paid_amount, due_date, payment_status) VALUES
(1,  1,  1, 2400.00, 2400.00, '2025-09-30', 'Paid'),
(2,  2,  1, 2400.00, 2400.00, '2025-09-30', 'Paid'),
(3,  3,  1, 2400.00,  800.00, '2025-09-30', 'Overdue'),
(4,  4,  1, 2400.00, 2400.00, '2025-09-30', 'Paid'),
(5,  5,  2, 2800.00, 2800.00, '2025-09-30', 'Paid'),
(6,  6,  2, 2800.00, 2800.00, '2025-09-30', 'Paid'),
(7,  7,  2, 2800.00,    0.00, '2025-09-30', 'Pending'),
(8,  8,  2, 2800.00, 2800.00, '2025-09-30', 'Paid'),
(9,  9,  3, 3200.00, 3200.00, '2025-09-30', 'Paid'),
(10, 10, 3, 3200.00, 3200.00, '2025-09-30', 'Paid'),
(11, 11, 3, 3200.00, 1600.00, '2025-09-30', 'Partial'),
(12, 12, 3, 3200.00,  500.00, '2025-09-30', 'Pending'),
(13, 13, 1, 2400.00, 2400.00, '2025-09-30', 'Paid'),
(14, 14, 2, 2800.00, 1400.00, '2025-09-30', 'Partial'),
(15, 15, 3, 3200.00, 3200.00, '2025-09-30', 'Paid');

INSERT IGNORE INTO payments (payment_id, fee_id, amount_paid, payment_method, payment_date, transaction_reference) VALUES
(1,  1,  2400.00, 'Bank Transfer', '2025-09-10', 'TXN-2025-0001'),
(2,  2,  2400.00, 'Card',          '2025-09-12', 'TXN-2025-0002'),
(3,  3,   800.00, 'UPI',           '2025-09-15', 'TXN-2025-0003'),
(4,  4,  2400.00, 'Bank Transfer', '2025-09-16', 'TXN-2025-0004'),
(5,  5,  2800.00, 'Card',          '2025-09-18', 'TXN-2025-0005'),
(6,  6,  2800.00, 'Bank Transfer', '2025-09-18', 'TXN-2025-0006'),
(7,  8,  2800.00, 'UPI',           '2025-09-20', 'TXN-2025-0007'),
(8,  9,  3200.00, 'Bank Transfer', '2025-09-21', 'TXN-2025-0008'),
(9,  10, 3200.00, 'Card',          '2025-09-22', 'TXN-2025-0009'),
(10, 11, 1600.00, 'Cheque',        '2025-09-25', 'TXN-2025-0010'),
(11, 12,  500.00, 'Cash',          '2025-09-26', 'TXN-2025-0011'),
(12, 13, 2400.00, 'UPI',           '2025-09-27', 'TXN-2025-0012'),
(13, 14, 1400.00, 'Card',          '2025-09-28', 'TXN-2025-0013'),
(14, 15, 3200.00, 'Bank Transfer', '2025-09-29', 'TXN-2025-0014');

INSERT IGNORE INTO discounts (discount_id, student_id, discount_amount, reason) VALUES
(1, 1,  300.00, 'Merit Scholarship'),
(2, 6,  400.00, 'Academic Excellence Award'),
(3, 10, 350.00, 'Sibling Discount');
