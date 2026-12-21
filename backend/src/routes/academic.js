import { Router } from 'express';
import { z } from 'zod';
import { executeQuery } from '../config/databases.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { publishEvent } from '../services/realtimeService.js';

const router = Router();
router.use(requireAuth);

router.get('/students', async (req, res, next) => {
  try {
    const rows = await executeQuery(
      'academic',
      `SELECT s.*, c.class_name, sec.section_name
       FROM students s
       JOIN classes c ON s.class_id = c.class_id
       JOIN sections sec ON s.section_id = sec.section_id
       ORDER BY s.student_id ASC`
    );
    res.json({ students: rows });
  } catch (err) {
    next(err);
  }
});

const createStudentSchema = z.object({
  admission_number: z.string().min(3).max(30),
  student_name: z.string().min(2).max(100),
  gender: z.enum(['Male', 'Female', 'Other']),
  date_of_birth: z.string(),
  class_id: z.coerce.number().int().positive(),
  section_id: z.coerce.number().int().positive(),
  parent_name: z.string().min(2).max(100),
  contact_number: z.string().min(5).max(25),
  email: z.string().email(),
  admission_date: z.string(),
});

router.post('/students', requireRole('admin'), validateBody(createStudentSchema), async (req, res, next) => {
  try {
    const b = req.validatedBody;
    const rows = await executeQuery(
      'academic',
      `INSERT INTO students
       (admission_number, student_name, gender, date_of_birth, class_id, section_id, parent_name, contact_number, email, admission_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        b.admission_number, b.student_name, b.gender, b.date_of_birth,
        b.class_id, b.section_id, b.parent_name, b.contact_number, b.email, b.admission_date,
      ]
    );
    const student = rows[0];
    publishEvent({
      type: 'student:created',
      title: 'New Student Enrolled',
      message: `${student.student_name} (${student.admission_number}) enrolled in Class ${student.class_id}.`,
      severity: 'success',
      category: 'academic',
      actor: req.user,
      data: { student_id: student.student_id, student_name: student.student_name },
    });
    res.status(201).json({ student });
  } catch (err) {
    next(err);
  }
});

router.get('/teachers', async (req, res, next) => {
  try {
    const rows = await executeQuery(
      'academic',
      `SELECT t.*, COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subjects
       FROM teachers t
       LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id
       LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id
       GROUP BY t.teacher_id
       ORDER BY t.teacher_id ASC`
    );
    res.json({ teachers: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/classes', async (req, res, next) => {
  try {
    const classes = await executeQuery('academic', 'SELECT * FROM classes ORDER BY class_id ASC');
    const sections = await executeQuery('academic', 'SELECT * FROM sections ORDER BY section_id ASC');
    const subjects = await executeQuery('academic', 'SELECT * FROM subjects ORDER BY subject_id ASC');
    const exams = await executeQuery('academic', 'SELECT * FROM exams ORDER BY exam_id ASC');
    res.json({ classes, sections, subjects, exams });
  } catch (err) {
    next(err);
  }
});

router.get('/marks', async (req, res, next) => {
  try {
    const rows = await executeQuery(
      'academic',
      `SELECT m.mark_id, m.student_id, s.student_name, s.admission_number, c.class_name,
              e.exam_id, e.exam_name, sub.subject_id, sub.subject_name, m.marks_obtained, m.maximum_marks
       FROM marks m
       JOIN students s ON m.student_id = s.student_id
       JOIN classes c ON s.class_id = c.class_id
       JOIN exams e ON m.exam_id = e.exam_id
       JOIN subjects sub ON m.subject_id = sub.subject_id
       ORDER BY s.student_id ASC, sub.subject_id ASC`
    );
    res.json({ marks: rows });
  } catch (err) {
    next(err);
  }
});

const upsertMarkSchema = z.object({
  student_id: z.coerce.number().int().positive(),
  exam_id: z.coerce.number().int().positive(),
  subject_id: z.coerce.number().int().positive(),
  marks_obtained: z.coerce.number().min(0).max(100),
  maximum_marks: z.coerce.number().positive().default(100),
});

router.post('/marks', requireRole('admin', 'teacher'), validateBody(upsertMarkSchema), async (req, res, next) => {
  try {
    const { student_id, exam_id, subject_id, marks_obtained, maximum_marks } = req.validatedBody;
    const rows = await executeQuery(
      'academic',
      `INSERT INTO marks (student_id, exam_id, subject_id, marks_obtained, maximum_marks)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, exam_id, subject_id)
       DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained, maximum_marks = EXCLUDED.maximum_marks
       RETURNING *`,
      [student_id, exam_id, subject_id, marks_obtained, maximum_marks]
    );
    const mark = rows[0];
    const isLow = Number(marks_obtained) < 40;
    publishEvent({
      type: 'mark:updated',
      title: isLow ? 'Low Score Alert' : 'Exam Mark Recorded',
      message: `Student #${student_id} scored ${marks_obtained}/${maximum_marks} (Subject #${subject_id}).`,
      severity: isLow ? 'warning' : 'info',
      category: 'academic',
      actor: req.user,
      data: { student_id, exam_id, subject_id, marks_obtained, maximum_marks },
    });
    res.status(201).json({ mark });
  } catch (err) {
    next(err);
  }
});

export default router;
