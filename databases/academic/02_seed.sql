-- ============================================================
-- EduMind AI - Seed Data: school_academic_db (PostgreSQL)
-- ============================================================

INSERT INTO classes (class_id, class_name, academic_year) VALUES
(1, 'Grade 8', '2025-2026'),
(2, 'Grade 9', '2025-2026'),
(3, 'Grade 10', '2025-2026')
ON CONFLICT (class_id) DO NOTHING;

INSERT INTO sections (section_id, class_id, section_name) VALUES
(1, 1, 'A'),
(2, 1, 'B'),
(3, 2, 'A'),
(4, 2, 'B'),
(5, 3, 'A'),
(6, 3, 'B')
ON CONFLICT (section_id) DO NOTHING;

INSERT INTO teachers (teacher_id, teacher_name, email, phone, qualification) VALUES
(1, 'Dr. Meera Nair', 'meera.nair@edumind.edu', '+1-555-0101', 'Ph.D. Mathematics'),
(2, 'Prof. Rajesh Kulkarni', 'rajesh.kulkarni@edumind.edu', '+1-555-0102', 'M.Sc. Physics'),
(3, 'Ms. Elena Rostova', 'elena.rostova@edumind.edu', '+1-555-0103', 'M.A. English Literature'),
(4, 'Mr. David Chen', 'david.chen@edumind.edu', '+1-555-0104', 'M.Tech Computer Science'),
(5, 'Mrs. Priya Menon', 'priya.menon@edumind.edu', '+1-555-0105', 'M.Sc. Chemistry'),
(6, 'Mr. Samuel Okafor', 'samuel.okafor@edumind.edu', '+1-555-0106', 'M.A. History')
ON CONFLICT (teacher_id) DO NOTHING;

INSERT INTO subjects (subject_id, subject_name) VALUES
(1, 'Mathematics'),
(2, 'Physics'),
(3, 'Chemistry'),
(4, 'English'),
(5, 'Computer Science'),
(6, 'History')
ON CONFLICT (subject_id) DO NOTHING;

INSERT INTO teacher_subjects (teacher_id, subject_id, class_id) VALUES
(1, 1, 1), (1, 1, 2), (1, 1, 3),
(2, 2, 1), (2, 2, 2), (2, 2, 3),
(5, 3, 2), (5, 3, 3),
(3, 4, 1), (3, 4, 2), (3, 4, 3),
(4, 5, 1), (4, 5, 2), (4, 5, 3),
(6, 6, 1), (6, 6, 2)
ON CONFLICT DO NOTHING;

INSERT INTO students (student_id, admission_number, student_name, gender, date_of_birth, class_id, section_id, parent_name, contact_number, email, admission_date) VALUES
(1,  'ADM-2023-001', 'Ananya Iyer',      'Female', '2012-03-14', 1, 1, 'Suresh Iyer',      '+1-555-1001', 'ananya.iyer@student.edumind.edu',      '2023-04-01'),
(2,  'ADM-2023-002', 'Vivaan Mehta',     'Male',   '2012-07-22', 1, 1, 'Nitin Mehta',      '+1-555-1002', 'vivaan.mehta@student.edumind.edu',     '2023-04-01'),
(3,  'ADM-2023-003', 'Aarav Sharma',     'Male',   '2012-01-19', 1, 2, 'Vikram Sharma',    '+1-555-1003', 'aarav.sharma@student.edumind.edu',     '2023-04-02'),
(4,  'ADM-2023-004', 'Diya Kapoor',      'Female', '2012-09-05', 1, 2, 'Sanjay Kapoor',    '+1-555-1004', 'diya.kapoor@student.edumind.edu',      '2023-04-02'),
(5,  'ADM-2023-005', 'Ishaan Gupta',     'Male',   '2011-11-11', 2, 3, 'Alok Gupta',       '+1-555-1005', 'ishaan.gupta@student.edumind.edu',     '2022-04-01'),
(6,  'ADM-2023-006', 'Maya Lin',         'Female', '2011-05-28', 2, 3, 'Wei Lin',          '+1-555-1006', 'maya.lin@student.edumind.edu',         '2022-04-01'),
(7,  'ADM-2023-007', 'Rohan Verma',      'Male',   '2011-08-17', 2, 4, 'Deepak Verma',     '+1-555-1007', 'rohan.verma@student.edumind.edu',      '2022-04-03'),
(8,  'ADM-2023-008', 'Sophia Martinez',  'Female', '2011-02-09', 2, 4, 'Carlos Martinez',  '+1-555-1008', 'sophia.martinez@student.edumind.edu',  '2022-04-03'),
(9,  'ADM-2023-009', 'Aditya Joshi',     'Male',   '2010-06-30', 3, 5, 'Prakash Joshi',    '+1-555-1009', 'aditya.joshi@student.edumind.edu',     '2021-04-01'),
(10, 'ADM-2023-010', 'Zara Khan',        'Female', '2010-12-12', 3, 5, 'Imran Khan',       '+1-555-1010', 'zara.khan@student.edumind.edu',        '2021-04-01'),
(11, 'ADM-2023-011', 'Liam O''Connor',   'Male',   '2010-04-25', 3, 6, 'Patrick O''Connor','+1-555-1011', 'liam.oconnor@student.edumind.edu',     '2021-04-02'),
(12, 'ADM-2023-012', 'Kabir Patel',      'Male',   '2010-10-03', 3, 6, 'Ramesh Patel',     '+1-555-1012', 'kabir.patel@student.edumind.edu',      '2021-04-02'),
(13, 'ADM-2024-013', 'Neha Reddy',       'Female', '2012-05-16', 1, 1, 'Venkat Reddy',     '+1-555-1013', 'neha.reddy@student.edumind.edu',       '2024-04-01'),
(14, 'ADM-2024-014', 'Ethan Brooks',     'Male',   '2011-09-21', 2, 3, 'Marcus Brooks',    '+1-555-1014', 'ethan.brooks@student.edumind.edu',     '2024-04-01'),
(15, 'ADM-2024-015', 'Sana Mirza',       'Female', '2010-07-08', 3, 5, 'Tariq Mirza',      '+1-555-1015', 'sana.mirza@student.edumind.edu',       '2024-04-01')
ON CONFLICT (student_id) DO NOTHING;

INSERT INTO exams (exam_id, exam_name, exam_date, academic_year) VALUES
(1, 'Mid-Term Examination', '2025-10-15', '2025-2026'),
(2, 'Final Examination',    '2026-03-10', '2025-2026')
ON CONFLICT (exam_id) DO NOTHING;

-- Marks for Mid-Term Examination (exam_id = 1)
-- Note: Aarav Sharma (3), Rohan Verma (7), Kabir Patel (12) scored < 40 in Mathematics (subject_id = 1)
INSERT INTO marks (student_id, exam_id, subject_id, marks_obtained, maximum_marks) VALUES
(1,  1, 1, 92, 100), (1,  1, 2, 88, 100), (1,  1, 4, 91, 100), (1,  1, 5, 95, 100),
(2,  1, 1, 78, 100), (2,  1, 2, 74, 100), (2,  1, 4, 80, 100), (2,  1, 5, 82, 100),
(3,  1, 1, 32, 100), (3,  1, 2, 45, 100), (3,  1, 4, 58, 100), (3,  1, 5, 50, 100),
(4,  1, 1, 85, 100), (4,  1, 2, 81, 100), (4,  1, 4, 89, 100), (4,  1, 5, 87, 100),
(5,  1, 1, 68, 100), (5,  1, 2, 72, 100), (5,  1, 3, 70, 100), (5,  1, 4, 75, 100),
(6,  1, 1, 96, 100), (6,  1, 2, 94, 100), (6,  1, 3, 91, 100), (6,  1, 4, 93, 100),
(7,  1, 1, 28, 100), (7,  1, 2, 39, 100), (7,  1, 3, 44, 100), (7,  1, 4, 52, 100),
(8,  1, 1, 84, 100), (8,  1, 2, 79, 100), (8,  1, 3, 83, 100), (8,  1, 4, 88, 100),
(9,  1, 1, 76, 100), (9,  1, 2, 80, 100), (9,  1, 3, 74, 100), (9,  1, 5, 85, 100),
(10, 1, 1, 90, 100), (10, 1, 2, 86, 100), (10, 1, 3, 89, 100), (10, 1, 5, 92, 100),
(11, 1, 1, 64, 100), (11, 1, 2, 67, 100), (11, 1, 3, 62, 100), (11, 1, 5, 71, 100),
(12, 1, 1, 35, 100), (12, 1, 2, 41, 100), (12, 1, 3, 38, 100), (12, 1, 5, 49, 100),
(13, 1, 1, 81, 100), (13, 1, 2, 77, 100), (13, 1, 4, 84, 100), (13, 1, 5, 79, 100),
(14, 1, 1, 55, 100), (14, 1, 2, 61, 100), (14, 1, 3, 59, 100), (14, 1, 4, 66, 100),
(15, 1, 1, 88, 100), (15, 1, 2, 91, 100), (15, 1, 3, 85, 100), (15, 1, 5, 90, 100)
ON CONFLICT DO NOTHING;

-- Sync sequences
SELECT setval('classes_class_id_seq', (SELECT COALESCE(MAX(class_id), 1) FROM classes));
SELECT setval('sections_section_id_seq', (SELECT COALESCE(MAX(section_id), 1) FROM sections));
SELECT setval('teachers_teacher_id_seq', (SELECT COALESCE(MAX(teacher_id), 1) FROM teachers));
SELECT setval('students_student_id_seq', (SELECT COALESCE(MAX(student_id), 1) FROM students));
SELECT setval('subjects_subject_id_seq', (SELECT COALESCE(MAX(subject_id), 1) FROM subjects));
SELECT setval('exams_exam_id_seq', (SELECT COALESCE(MAX(exam_id), 1) FROM exams));
