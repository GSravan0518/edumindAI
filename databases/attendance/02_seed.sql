-- ============================================================
-- EduMind AI - Seed Data: school_attendance_db (PostgreSQL)
-- ============================================================

-- 10 attendance sessions per class (30 sessions total)
INSERT INTO attendance_sessions (session_id, class_id, attendance_date, session_type) VALUES
(1,  1, '2025-10-01', 'Full Day'), (2,  1, '2025-10-02', 'Full Day'), (3,  1, '2025-10-03', 'Full Day'),
(4,  1, '2025-10-06', 'Full Day'), (5,  1, '2025-10-07', 'Full Day'), (6,  1, '2025-10-08', 'Full Day'),
(7,  1, '2025-10-09', 'Full Day'), (8,  1, '2025-10-10', 'Full Day'), (9,  1, '2025-10-13', 'Full Day'),
(10, 1, '2025-10-14', 'Full Day'),
(11, 2, '2025-10-01', 'Full Day'), (12, 2, '2025-10-02', 'Full Day'), (13, 2, '2025-10-03', 'Full Day'),
(14, 2, '2025-10-06', 'Full Day'), (15, 2, '2025-10-07', 'Full Day'), (16, 2, '2025-10-08', 'Full Day'),
(17, 2, '2025-10-09', 'Full Day'), (18, 2, '2025-10-10', 'Full Day'), (19, 2, '2025-10-13', 'Full Day'),
(20, 2, '2025-10-14', 'Full Day'),
(21, 3, '2025-10-01', 'Full Day'), (22, 3, '2025-10-02', 'Full Day'), (23, 3, '2025-10-03', 'Full Day'),
(24, 3, '2025-10-06', 'Full Day'), (25, 3, '2025-10-07', 'Full Day'), (26, 3, '2025-10-08', 'Full Day'),
(27, 3, '2025-10-09', 'Full Day'), (28, 3, '2025-10-10', 'Full Day'), (29, 3, '2025-10-13', 'Full Day'),
(30, 3, '2025-10-14', 'Full Day')
ON CONFLICT (session_id) DO NOTHING;

-- Class 1 students: 1 (100%), 2 (90%), 3 Aarav Sharma (50% - <75%), 4 (90%), 13 (80%)
INSERT INTO student_attendance (session_id, student_id, status, remarks) VALUES
(1,1,'Present',NULL),(2,1,'Present',NULL),(3,1,'Present',NULL),(4,1,'Present',NULL),(5,1,'Present',NULL),
(6,1,'Present',NULL),(7,1,'Present',NULL),(8,1,'Present',NULL),(9,1,'Present',NULL),(10,1,'Present',NULL),

(1,2,'Present',NULL),(2,2,'Present',NULL),(3,2,'Late','Bus delay'),(4,2,'Present',NULL),(5,2,'Present',NULL),
(6,2,'Present',NULL),(7,2,'Absent','Sick'),(8,2,'Present',NULL),(9,2,'Present',NULL),(10,2,'Present',NULL),

(1,3,'Absent','Unexcused'),(2,3,'Absent','Unexcused'),(3,3,'Present',NULL),(4,3,'Absent','Sick'),(5,3,'Present',NULL),
(6,3,'Absent','Family travel'),(7,3,'Present',NULL),(8,3,'Absent','Unexcused'),(9,3,'Present',NULL),(10,3,'Present',NULL),

(1,4,'Present',NULL),(2,4,'Present',NULL),(3,4,'Present',NULL),(4,4,'Present',NULL),(5,4,'Absent','Medical'),
(6,4,'Present',NULL),(7,4,'Present',NULL),(8,4,'Present',NULL),(9,4,'Present',NULL),(10,4,'Present',NULL),

(1,13,'Present',NULL),(2,13,'Absent','Fever'),(3,13,'Present',NULL),(4,13,'Present',NULL),(5,13,'Present',NULL),
(6,13,'Absent','Fever'),(7,13,'Present',NULL),(8,13,'Present',NULL),(9,13,'Present',NULL),(10,13,'Present',NULL),

-- Class 2 students: 5 (90%), 6 (100%), 7 Rohan Verma (40% - <75%), 8 (90%), 14 (70% - <75%)
(11,5,'Present',NULL),(12,5,'Present',NULL),(13,5,'Present',NULL),(14,5,'Absent','Cold'),(15,5,'Present',NULL),
(16,5,'Present',NULL),(17,5,'Present',NULL),(18,5,'Present',NULL),(19,5,'Present',NULL),(20,5,'Present',NULL),

(11,6,'Present',NULL),(12,6,'Present',NULL),(13,6,'Present',NULL),(14,6,'Present',NULL),(15,6,'Present',NULL),
(16,6,'Present',NULL),(17,6,'Present',NULL),(18,6,'Present',NULL),(19,6,'Present',NULL),(20,6,'Present',NULL),

(11,7,'Absent','Unexcused'),(12,7,'Absent','Unexcused'),(13,7,'Absent','Sick'),(14,7,'Present',NULL),(15,7,'Absent','Unexcused'),
(16,7,'Present',NULL),(17,7,'Absent','Unexcused'),(18,7,'Present',NULL),(19,7,'Absent','Unexcused'),(20,7,'Present',NULL),

(11,8,'Present',NULL),(12,8,'Present',NULL),(13,8,'Present',NULL),(14,8,'Present',NULL),(15,8,'Present',NULL),
(16,8,'Absent','Dental'),(17,8,'Present',NULL),(18,8,'Present',NULL),(19,8,'Present',NULL),(20,8,'Present',NULL),

(11,14,'Present',NULL),(12,14,'Absent','Travel'),(13,14,'Absent','Travel'),(14,14,'Present',NULL),(15,14,'Present',NULL),
(16,14,'Present',NULL),(17,14,'Absent','Sick'),(18,14,'Present',NULL),(19,14,'Present',NULL),(20,14,'Present',NULL),

-- Class 3 students: 9 (90%), 10 (100%), 11 (80%), 12 Kabir Patel (60% - <75%), 15 (90%)
(21,9,'Present',NULL),(22,9,'Present',NULL),(23,9,'Present',NULL),(24,9,'Present',NULL),(25,9,'Absent','Migraine'),
(26,9,'Present',NULL),(27,9,'Present',NULL),(28,9,'Present',NULL),(29,9,'Present',NULL),(30,9,'Present',NULL),

(21,10,'Present',NULL),(22,10,'Present',NULL),(23,10,'Present',NULL),(24,10,'Present',NULL),(25,10,'Present',NULL),
(26,10,'Present',NULL),(27,10,'Present',NULL),(28,10,'Present',NULL),(29,10,'Present',NULL),(30,10,'Present',NULL),

(21,11,'Present',NULL),(22,11,'Absent','Sports meet'),(23,11,'Present',NULL),(24,11,'Present',NULL),(25,11,'Present',NULL),
(26,11,'Absent','Sports meet'),(27,11,'Present',NULL),(28,11,'Present',NULL),(29,11,'Present',NULL),(30,11,'Present',NULL),

(21,12,'Absent','Unexcused'),(22,12,'Present',NULL),(23,12,'Absent','Sick'),(24,12,'Present',NULL),(25,12,'Absent','Unexcused'),
(26,12,'Present',NULL),(27,12,'Absent','Unexcused'),(28,12,'Present',NULL),(29,12,'Present',NULL),(30,12,'Present',NULL),

(21,15,'Present',NULL),(22,15,'Present',NULL),(23,15,'Present',NULL),(24,15,'Present',NULL),(25,15,'Present',NULL),
(26,15,'Present',NULL),(27,15,'Absent','Family event'),(28,15,'Present',NULL),(29,15,'Present',NULL),(30,15,'Present',NULL)
ON CONFLICT DO NOTHING;

INSERT INTO teacher_attendance (teacher_id, attendance_date, status) VALUES
(1, '2025-10-13', 'Present'), (2, '2025-10-13', 'Present'), (3, '2025-10-13', 'Present'),
(4, '2025-10-13', 'On Leave'), (5, '2025-10-13', 'Present'), (6, '2025-10-13', 'Present'),
(1, '2025-10-14', 'Present'), (2, '2025-10-14', 'Present'), (3, '2025-10-14', 'Late'),
(4, '2025-10-14', 'Present'), (5, '2025-10-14', 'Present'), (6, '2025-10-14', 'Present')
ON CONFLICT DO NOTHING;

INSERT INTO leave_requests (leave_id, student_id, teacher_id, applicant_type, start_date, end_date, reason, status) VALUES
(1, 3, NULL, 'Student', '2025-10-06', '2025-10-08', 'Family travel out of state', 'Approved'),
(2, 11, NULL, 'Student', '2025-10-02', '2025-10-08', 'Inter-school athletics championship', 'Approved'),
(3, NULL, 4, 'Teacher', '2025-10-13', '2025-10-13', 'Medical appointment', 'Approved'),
(4, 7, NULL, 'Student', '2025-10-16', '2025-10-18', 'Viral fever recovery', 'Pending')
ON CONFLICT (leave_id) DO NOTHING;

SELECT setval('attendance_sessions_session_id_seq', (SELECT COALESCE(MAX(session_id), 1) FROM attendance_sessions));
SELECT setval('leave_requests_leave_id_seq', (SELECT COALESCE(MAX(leave_id), 1) FROM leave_requests));
