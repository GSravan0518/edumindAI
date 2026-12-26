-- ============================================================
-- EduMind AI - Database 3: school_attendance_db (PostgreSQL)
-- ============================================================

CREATE TABLE IF NOT EXISTS attendance_sessions (
    session_id SERIAL PRIMARY KEY,
    class_id INT NOT NULL,
    attendance_date DATE NOT NULL,
    session_type VARCHAR(20) NOT NULL CHECK (session_type IN ('Morning', 'Afternoon', 'Full Day')),
    UNIQUE (class_id, attendance_date, session_type)
);

CREATE TABLE IF NOT EXISTS student_attendance (
    attendance_id SERIAL PRIMARY KEY,
    session_id INT NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
    student_id INT NOT NULL,
    status VARCHAR(15) NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Excused')),
    remarks VARCHAR(200),
    UNIQUE (session_id, student_id)
);

CREATE TABLE IF NOT EXISTS teacher_attendance (
    attendance_id SERIAL PRIMARY KEY,
    teacher_id INT NOT NULL,
    attendance_date DATE NOT NULL,
    status VARCHAR(15) NOT NULL CHECK (status IN ('Present', 'Absent', 'On Leave', 'Late')),
    sessions_allotted INT NOT NULL DEFAULT 5 CHECK (sessions_allotted >= 0),
    sessions_taken INT NOT NULL DEFAULT 5 CHECK (sessions_taken >= 0),
    remarks VARCHAR(200),
    UNIQUE (teacher_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
    leave_id SERIAL PRIMARY KEY,
    student_id INT,
    teacher_id INT,
    applicant_type VARCHAR(15) NOT NULL CHECK (applicant_type IN ('Student', 'Teacher')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason VARCHAR(255) NOT NULL,
    status VARCHAR(15) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_student_attendance_student ON student_attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_teacher ON teacher_attendance(teacher_id);
