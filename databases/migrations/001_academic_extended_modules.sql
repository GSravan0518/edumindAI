-- ============================================================
-- Non-Destructive Migration 001: Extended Modules (school_academic_db)
-- Preserves all existing tables, primary keys, and records.
-- ============================================================

-- H. Assignment Management
CREATE TABLE IF NOT EXISTS assignments (
    assignment_id SERIAL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    subject_id INT NOT NULL REFERENCES subjects(subject_id),
    class_id INT NOT NULL REFERENCES classes(class_id),
    teacher_id INT NOT NULL REFERENCES teachers(teacher_id),
    due_date DATE NOT NULL,
    max_marks INT NOT NULL DEFAULT 20
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
    submission_id SERIAL PRIMARY KEY,
    assignment_id INT NOT NULL REFERENCES assignments(assignment_id) ON DELETE CASCADE,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    submitted_at DATE,
    status VARCHAR(20) NOT NULL CHECK (status IN ('Submitted', 'Late', 'Pending')),
    marks_awarded NUMERIC(5,2),
    UNIQUE (assignment_id, student_id)
);

-- I. Library Management
CREATE TABLE IF NOT EXISTS library_books (
    book_id SERIAL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    author VARCHAR(100) NOT NULL,
    category VARCHAR(60) NOT NULL,
    total_copies INT NOT NULL DEFAULT 5,
    available_copies INT NOT NULL DEFAULT 5
);

CREATE TABLE IF NOT EXISTS library_issues (
    issue_id SERIAL PRIMARY KEY,
    book_id INT NOT NULL REFERENCES library_books(book_id) ON DELETE CASCADE,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    issue_date DATE NOT NULL,
    due_date DATE NOT NULL,
    return_date DATE,
    status VARCHAR(20) NOT NULL CHECK (status IN ('Issued', 'Returned', 'Overdue'))
);

-- J. Transport Management
CREATE TABLE IF NOT EXISTS transport_routes (
    route_id SERIAL PRIMARY KEY,
    route_name VARCHAR(100) NOT NULL UNIQUE,
    vehicle_number VARCHAR(30) NOT NULL,
    driver_name VARCHAR(100) NOT NULL,
    monthly_fee NUMERIC(8,2) NOT NULL DEFAULT 120.00
);

CREATE TABLE IF NOT EXISTS student_transport (
    allocation_id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    route_id INT NOT NULL REFERENCES transport_routes(route_id) ON DELETE CASCADE,
    pickup_stop VARCHAR(100) NOT NULL,
    UNIQUE (student_id)
);

-- L. Discipline & Activities
CREATE TABLE IF NOT EXISTS discipline_activities (
    record_id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    record_type VARCHAR(25) NOT NULL CHECK (record_type IN ('Achievement', 'Sports', 'Competition', 'Disciplinary')),
    title VARCHAR(160) NOT NULL,
    event_date DATE NOT NULL,
    action_taken VARCHAR(200)
);

-- M. School Calendar & Announcements
CREATE TABLE IF NOT EXISTS school_events (
    event_id SERIAL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    event_type VARCHAR(30) NOT NULL CHECK (event_type IN ('Holiday', 'PTM', 'Exam', 'Announcement', 'Sports')),
    event_date DATE NOT NULL,
    description VARCHAR(255)
);

-- Idempotent sample seed data (only inserted if tables are empty)
INSERT INTO assignments (assignment_id, title, subject_id, class_id, teacher_id, due_date, max_marks)
VALUES
  (1, 'Quadratic Equations Problem Set', 1, 3, 1, '2026-12-20', 20),
  (2, 'Newtonian Mechanics Lab Report', 2, 2, 2, '2026-12-22', 25),
  (3, 'Database Normalization Project', 5, 4, 11, '2026-12-24', 30),
  (4, 'Macroeconomics Policy Essay', 8, 5, 8, '2026-12-23', 25)
ON CONFLICT (assignment_id) DO NOTHING;

INSERT INTO assignment_submissions (assignment_id, student_id, submitted_at, status, marks_awarded)
VALUES
  (1, 9,  '2026-12-19', 'Submitted', 19),
  (1, 10, '2026-12-19', 'Submitted', 20),
  (1, 11, '2026-12-21', 'Late', 15),
  (1, 12, NULL,         'Pending', NULL),
  (2, 5,  '2026-12-21', 'Submitted', 22),
  (2, 6,  '2026-12-20', 'Submitted', 25),
  (2, 7,  NULL,         'Pending', NULL),
  (2, 8,  '2026-12-22', 'Submitted', 23)
ON CONFLICT DO NOTHING;

INSERT INTO library_books (book_id, title, author, category, total_copies, available_copies)
VALUES
  (1, 'Introduction to Algorithms', 'Thomas Cormen', 'Computer Science', 8, 5),
  (2, 'Calculus Made Easy', 'Silvanus Thompson', 'Mathematics', 10, 8),
  (3, 'Concepts of Physics Vol 1', 'H.C. Verma', 'Physics', 12, 9),
  (4, 'To Kill a Mockingbird', 'Harper Lee', 'Literature', 6, 4)
ON CONFLICT (book_id) DO NOTHING;

INSERT INTO library_issues (issue_id, book_id, student_id, issue_date, due_date, return_date, status)
VALUES
  (1, 1, 9,  '2026-12-01', '2026-12-15', NULL, 'Overdue'),
  (2, 2, 3,  '2026-12-05', '2026-12-19', NULL, 'Overdue'),
  (3, 3, 6,  '2026-12-10', '2026-12-24', '2026-12-22', 'Returned'),
  (4, 4, 10, '2026-12-18', '2027-01-02', NULL, 'Issued')
ON CONFLICT (issue_id) DO NOTHING;

INSERT INTO transport_routes (route_id, route_name, vehicle_number, driver_name, monthly_fee)
VALUES
  (1, 'North Campus Express', 'BUS-101', 'Ramesh Kumar', 120.00),
  (2, 'East Valley Route',    'BUS-102', 'Suresh Yadav', 135.00),
  (3, 'West Lake Shuttle',    'BUS-103', 'Mahesh Patil', 110.00)
ON CONFLICT (route_id) DO NOTHING;

INSERT INTO student_transport (student_id, route_id, pickup_stop)
VALUES
  (1, 1, 'Oakwood Avenue'),
  (3, 2, 'Riverview Park'),
  (6, 1, 'Maple Street'),
  (7, 3, 'Greenfield Plaza'),
  (10, 2, 'Central Station')
ON CONFLICT DO NOTHING;

INSERT INTO discipline_activities (record_id, student_id, record_type, title, event_date, action_taken)
VALUES
  (1, 1,  'Achievement',  'National Math Olympiad Gold Medalist', '2026-11-14', 'Certificate & Merit Citation'),
  (2, 6,  'Competition',  'Regional Robotics Hackathon Winner',   '2026-11-28', 'Trophy Awarded'),
  (3, 3,  'Disciplinary', 'Repeated unexcused absences',          '2026-12-10', 'Parent counselor meeting scheduled'),
  (4, 11, 'Sports',       'Inter-School 400m Sprint Silver',      '2026-12-05', 'Sports Excellence Medal')
ON CONFLICT (record_id) DO NOTHING;

INSERT INTO school_events (event_id, title, event_type, event_date, description)
VALUES
  (1, 'Winter Term Parent-Teacher Meeting', 'PTM',          '2026-12-30', 'Individual progress review for Grades 8-12'),
  (2, 'New Year Holiday',                   'Holiday',      '2027-01-01', 'School closed for New Year Day'),
  (3, 'Annual Science & AI Expo',           'Announcement', '2027-01-15', 'Student project showcase in Main Auditorium')
ON CONFLICT (event_id) DO NOTHING;

SELECT setval('assignments_assignment_id_seq', (SELECT COALESCE(MAX(assignment_id), 1) FROM assignments));
SELECT setval('library_books_book_id_seq', (SELECT COALESCE(MAX(book_id), 1) FROM library_books));
SELECT setval('library_issues_issue_id_seq', (SELECT COALESCE(MAX(issue_id), 1) FROM library_issues));
SELECT setval('transport_routes_route_id_seq', (SELECT COALESCE(MAX(route_id), 1) FROM transport_routes));
SELECT setval('discipline_activities_record_id_seq', (SELECT COALESCE(MAX(record_id), 1) FROM discipline_activities));
SELECT setval('school_events_event_id_seq', (SELECT COALESCE(MAX(event_id), 1) FROM school_events));
