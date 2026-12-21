import { Router } from 'express';
import { z } from 'zod';
import { executeQuery } from '../config/databases.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { publishEvent } from '../services/realtimeService.js';

const router = Router();
router.use(requireAuth);

router.get('/summary', async (req, res, next) => {
  try {
    const [attendanceRows, students] = await Promise.all([
      executeQuery(
        'attendance',
        `SELECT student_id,
                COUNT(*)::int AS total_sessions,
                SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_percentage
         FROM student_attendance
         GROUP BY student_id
         ORDER BY attendance_percentage ASC`
      ),
      executeQuery(
        'academic',
        `SELECT s.student_id, s.student_name, s.admission_number, c.class_name, sec.section_name
         FROM students s
         JOIN classes c ON s.class_id = c.class_id
         JOIN sections sec ON s.section_id = sec.section_id`
      ),
    ]);

    const studentMap = new Map(students.map((s) => [s.student_id, s]));
    const summary = attendanceRows.map((row) => ({
      ...row,
      student_name: studentMap.get(row.student_id)?.student_name || `Student #${row.student_id}`,
      admission_number: studentMap.get(row.student_id)?.admission_number || '',
      class_name: studentMap.get(row.student_id)?.class_name || '',
      section_name: studentMap.get(row.student_id)?.section_name || '',
    }));

    res.json({ summary });
  } catch (err) {
    next(err);
  }
});

router.get('/leaves', async (req, res, next) => {
  try {
    const [leaves, students, teachers] = await Promise.all([
      executeQuery('attendance', 'SELECT * FROM leave_requests ORDER BY created_at DESC'),
      executeQuery('academic', 'SELECT student_id, student_name FROM students'),
      executeQuery('academic', 'SELECT teacher_id, teacher_name FROM teachers'),
    ]);

    const sMap = new Map(students.map((s) => [s.student_id, s.student_name]));
    const tMap = new Map(teachers.map((t) => [t.teacher_id, t.teacher_name]));

    const enriched = leaves.map((l) => ({
      ...l,
      applicant_name: l.applicant_type === 'Student' ? sMap.get(l.student_id) : tMap.get(l.teacher_id),
    }));

    res.json({ leaves: enriched });
  } catch (err) {
    next(err);
  }
});

const leaveStatusSchema = z.object({
  status: z.enum(['Pending', 'Approved', 'Rejected']),
});

router.patch('/leaves/:leaveId', requireRole('admin', 'teacher'), validateBody(leaveStatusSchema), async (req, res, next) => {
  try {
    const leaveId = Number(req.params.leaveId);
    const { status } = req.validatedBody;
    const rows = await executeQuery(
      'attendance',
      'UPDATE leave_requests SET status = $1 WHERE leave_id = $2 RETURNING *',
      [status, leaveId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Leave request not found.' });
    }
    publishEvent({
      type: 'leave:updated',
      title: `Leave Request ${status}`,
      message: `Leave #${leaveId} (${rows[0].applicant_type}) was ${status.toLowerCase()}.`,
      severity: status === 'Approved' ? 'success' : status === 'Rejected' ? 'warning' : 'info',
      category: 'attendance',
      actor: req.user,
      data: { leave_id: leaveId, status },
    });
    return res.json({ leave: rows[0] });
  } catch (err) {
    return next(err);
  }
});

const markAttendanceSchema = z.object({
  class_id: z.coerce.number().int().positive(),
  attendance_date: z.string(),
  session_type: z.enum(['Morning', 'Afternoon', 'Full Day']).default('Full Day'),
  student_id: z.coerce.number().int().positive(),
  status: z.enum(['Present', 'Absent', 'Late', 'Excused']),
  remarks: z.string().max(200).optional().default(''),
});

router.post('/mark', requireRole('admin', 'teacher'), validateBody(markAttendanceSchema), async (req, res, next) => {
  try {
    const { class_id, attendance_date, session_type, student_id, status, remarks } = req.validatedBody;
    const sessionRows = await executeQuery(
      'attendance',
      `INSERT INTO attendance_sessions (class_id, attendance_date, session_type)
       VALUES ($1, $2, $3)
       ON CONFLICT (class_id, attendance_date, session_type) DO UPDATE SET session_type = EXCLUDED.session_type
       RETURNING session_id`,
      [class_id, attendance_date, session_type]
    );

    const sessionId = sessionRows[0].session_id;
    const attRows = await executeQuery(
      'attendance',
      `INSERT INTO student_attendance (session_id, student_id, status, remarks)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
       RETURNING *`,
      [sessionId, student_id, status, remarks || null]
    );

    publishEvent({
      type: 'attendance:marked',
      title: status === 'Absent' ? 'Student Marked Absent' : 'Attendance Marked',
      message: `Student #${student_id} marked ${status} for ${attendance_date} (${session_type}).`,
      severity: status === 'Absent' ? 'warning' : 'info',
      category: 'attendance',
      actor: req.user,
      data: { class_id, attendance_date, session_type, student_id, status },
    });

    res.status(201).json({ attendance: attRows[0] });
  } catch (err) {
    next(err);
  }
});

const bulkMarkSchema = z.object({
  class_id: z.coerce.number().int().positive(),
  attendance_date: z.string().min(8),
  session_type: z.enum(['Morning', 'Afternoon', 'Full Day']).default('Full Day'),
  records: z
    .array(
      z.object({
        student_id: z.coerce.number().int().positive(),
        status: z.enum(['Present', 'Absent', 'Late', 'Excused']),
        remarks: z.string().max(200).optional().default(''),
      })
    )
    .min(1)
    .max(200),
});

router.post('/mark-bulk', requireRole('admin', 'teacher'), validateBody(bulkMarkSchema), async (req, res, next) => {
  try {
    const { class_id, attendance_date, session_type, records } = req.validatedBody;
    const sessionRows = await executeQuery(
      'attendance',
      `INSERT INTO attendance_sessions (class_id, attendance_date, session_type)
       VALUES ($1, $2, $3)
       ON CONFLICT (class_id, attendance_date, session_type) DO UPDATE SET session_type = EXCLUDED.session_type
       RETURNING session_id`,
      [class_id, attendance_date, session_type]
    );
    const sessionId = sessionRows[0].session_id;

    const results = await Promise.all(
      records.map((r) =>
        executeQuery(
          'attendance',
          `INSERT INTO student_attendance (session_id, student_id, status, remarks)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks
           RETURNING *`,
          [sessionId, r.student_id, r.status, r.remarks || null]
        ).then((rows) => rows[0])
      )
    );

    const absentCount = records.filter((r) => r.status === 'Absent').length;
    const presentCount = records.filter((r) => r.status === 'Present').length;

    publishEvent({
      type: 'attendance:bulk_marked',
      title: 'Live Roll-Call Submitted',
      message: `Class #${class_id} (${attendance_date}, ${session_type}): ${presentCount} Present, ${absentCount} Absent out of ${records.length}.`,
      severity: absentCount > 0 ? 'warning' : 'success',
      category: 'attendance',
      actor: req.user,
      data: { class_id, attendance_date, session_type, total: records.length, presentCount, absentCount },
    });

    res.status(201).json({ session_id: sessionId, count: results.length, records: results });
  } catch (err) {
    next(err);
  }
});

export default router;
