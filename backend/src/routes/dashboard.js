import { Router } from 'express';
import { executeQuery } from '../config/databases.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', async (req, res, next) => {
  try {
    const [
      studentStats,
      subjectAvg,
      feeStats,
      feeByStatus,
      attendanceStats,
      classAttendance,
    ] = await Promise.all([
      executeQuery('academic', 'SELECT COUNT(*)::int AS total_students FROM students'),
      executeQuery(
        'academic',
        `SELECT sub.subject_name, ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks
         FROM marks m
         JOIN subjects sub ON m.subject_id = sub.subject_id
         GROUP BY sub.subject_name
         ORDER BY average_marks DESC`
      ),
      executeQuery(
        'finance',
        `SELECT COALESCE(SUM(total_fee), 0) AS total_billed,
                COALESCE(SUM(paid_amount), 0) AS total_collected,
                COALESCE(SUM(total_fee - paid_amount), 0) AS total_pending
         FROM student_fees`
      ),
      executeQuery(
        'finance',
        `SELECT payment_status AS status, COUNT(*) AS count, SUM(total_fee - paid_amount) AS pending_amount
         FROM student_fees
         GROUP BY payment_status`
      ),
      executeQuery(
        'attendance',
        `SELECT ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS avg_attendance
         FROM student_attendance`
      ),
      executeQuery(
        'attendance',
        `SELECT s.class_id,
                ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_rate
         FROM student_attendance sa
         JOIN attendance_sessions s ON sa.session_id = s.session_id
         GROUP BY s.class_id
         ORDER BY s.class_id ASC`
      ),
    ]);

    res.json({
      kpis: {
        totalStudents: studentStats[0]?.total_students || 0,
        totalCollected: Number(feeStats[0]?.total_collected || 0),
        totalPending: Number(feeStats[0]?.total_pending || 0),
        avgAttendance: attendanceStats[0]?.avg_attendance || 0,
      },
      charts: {
        subjectAverageMarks: subjectAvg,
        feeByStatus,
        classAttendance: classAttendance.map((c) => ({
          className: `Grade ${c.class_id + 7}`,
          attendance_rate: c.attendance_rate,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
