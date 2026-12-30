/**
 * Secure, Typed Agent Tool Registry (Phases 3, 4 & 9).
 *
 * Exposes domain-specific, Zod-validated, parameterized read-only tools and
 * confirmation-gated draft administrative actions across all school modules.
 * ZERO raw SQL execution tool is exposed to the AI model.
 */

import { z } from 'zod';
import { Type } from '@google/genai';
import { executeQuery } from '../config/databases.js';
import { applyRoleMasking } from './securityGuard.js';
import { validateSql } from './sqlValidator.js';
import { getSchemaPromptText, DATABASE_SCHEMAS } from './schemaRegistry.js';
import { recordAuditEvent } from './auditService.js';
import { getRankedStudents, compareLastTwoExams, compareTwoStudents, getSubjectPerformanceRanking } from './studentIntelligenceService.js';
import {
  getDailyAttendanceSummary,
  getStudentsByAttendanceStatus,
  getStudentAttendanceExtremes,
  getAttendanceExtremesByDimension,
  compareAttendanceBetweenDates,
  getMonthlyAttendanceSummary,
  getClassOrTeacherSchedule,
  getWeekdayName,
} from './attendanceIntelligenceService.js';
import {
  canAccessFinance,
  getMonthlyFeeCollection,
  getOutstandingFeeSummary,
  getFacultySalarySummary,
} from './financeIntelligenceService.js';
import {
  validateComprehensiveReportData,
  formatValidatedComprehensiveReport,
} from './reportValidationService.js';

const ALL_ROLES = ['admin', 'teacher', 'accountant'];
const FINANCE_ROLES = ['admin', 'accountant'];
const ALERT_ROLES = ['admin', 'teacher'];

function fmtMoney(v) {
  const n = Number(v);
  return Number.isFinite(n) ? `$${n.toLocaleString('en-US')}` : String(v);
}

function validateIsoDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { valid: false, error: 'Date must be in YYYY-MM-DD format.' };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12) return { valid: false, error: `Invalid month: ${mo}.` };
  const maxD = new Date(y, mo, 0).getDate();
  if (d < 1 || d > maxD) return { valid: false, error: `Invalid calendar date: ${iso} (month has ${maxD} days).` };
  return { valid: true };
}

async function resolveSingleStudent(queryText) {
  const q = String(queryText || '').trim();
  const pattern = `%${q}%`;
  const rows = await executeQuery(
    'academic',
    `SELECT s.student_id, s.admission_number, s.student_name, s.gender,
            TO_CHAR(s.date_of_birth,'YYYY-MM-DD') AS date_of_birth,
            c.class_name, sec.section_name, s.parent_name, s.contact_number, s.email,
            TO_CHAR(s.admission_date,'YYYY-MM-DD') AS admission_date
     FROM students s
     JOIN classes c ON s.class_id = c.class_id
     JOIN sections sec ON s.section_id = sec.section_id
     WHERE s.student_name ILIKE $1 OR s.admission_number ILIKE $1
     ORDER BY s.student_id ASC
     LIMIT 10`,
    [pattern]
  );
  if (!rows.length) return { status: 'not_found', matches: [] };
  const exact = rows.filter((r) => r.student_name.toLowerCase() === q.toLowerCase() || r.admission_number.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return { status: 'unique', student: exact[0], matches: exact };
  if (rows.length === 1) return { status: 'unique', student: rows[0], matches: rows };
  return { status: 'ambiguous', matches: rows };
}

const TOOL_DEFINITIONS = [
  // ==================== STUDENT INTELLIGENCE ====================
  {
    name: 'lookup_student_profile',
    group: 'student',
    humanLabel: 'Looking up student profile',
    description: 'Finds a student by full/partial name or admission number (e.g., ADM-2024-0003) and returns profile, attendance summary, and (if authorized) fee status.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ status: unique|ambiguous|not_found, rows: StudentProfile[] }',
    inputSchema: z.object({ query: z.string().min(2).max(100) }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: { query: { type: Type.STRING, description: 'Student name or admission number.' } },
      required: ['query'],
    },
    async handler({ query }, { userRole }) {
      const found = await resolveSingleStudent(query);
      if (found.status === 'not_found') {
        return { databasesUsed: ['academic'], rows: [], summary: { status: 'not_found', query } };
      }
      if (found.status === 'ambiguous') {
        const masked = applyRoleMasking(found.matches, userRole);
        return {
          databasesUsed: ['academic'],
          rows: masked,
          summary: { status: 'ambiguous', count: masked.length, candidates: masked.map((r) => `${r.student_name} (${r.admission_number})`) },
        };
      }
      const s = found.student;
      const dbs = ['academic', 'attendance'];
      const [attRows, marksRows] = await Promise.all([
        executeQuery(
          'attendance',
          `SELECT COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance WHERE student_id = $1`,
          [s.student_id]
        ),
        executeQuery(
          'academic',
          `SELECT ROUND(AVG(marks_obtained)::numeric,2)::float AS average_marks,
                  SUM(marks_obtained)::float AS total_marks,
                  SUM(maximum_marks)::float AS max_total
           FROM marks WHERE student_id = $1`,
          [s.student_id]
        ),
      ]);
      let feeSummary = null;
      if (canAccessFinance(userRole)) {
        dbs.push('finance');
        const fRows = await executeQuery(
          'finance',
          `SELECT COALESCE(SUM(total_fee),0) AS total_fee,
                  COALESCE(SUM(paid_amount),0) AS paid_amount,
                  COALESCE(SUM(total_fee - paid_amount),0) AS balance_due,
                  MAX(payment_status) AS payment_status
           FROM student_fees WHERE student_id = ?`,
          [s.student_id]
        );
        feeSummary = fRows[0] || null;
      }
      const merged = applyRoleMasking([{ ...s, ...(marksRows[0] || {}), ...(attRows[0] || {}), ...(feeSummary || {}) }], userRole);
      return {
        databasesUsed: dbs,
        rows: merged,
        summary: { status: 'unique', student: merged[0] },
        memoryPatch: { lastEntity: { type: 'student', record: { student_id: s.student_id, admission_number: s.admission_number, student_name: s.student_name } }, lastNotFoundName: null, lastDomain: 'student' },
      };
    },
  },
  {
    name: 'get_student_academic_history',
    group: 'student',
    humanLabel: 'Checking student academic history',
    description: 'Returns exam-by-exam and subject-wise marks for a specific student (optional subject filter).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ student, rows: MarkRecord[] }',
    inputSchema: z.object({
      student_query: z.string().min(2).max(100),
      subject: z.string().max(60).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        student_query: { type: Type.STRING, description: 'Student name or admission number.' },
        subject: { type: Type.STRING, description: 'Optional subject name (e.g. Mathematics).' },
      },
      required: ['student_query'],
    },
    async handler({ student_query, subject }, { userRole }) {
      const found = await resolveSingleStudent(student_query);
      if (found.status !== 'unique') {
        return { databasesUsed: ['academic'], rows: applyRoleMasking(found.matches, userRole), summary: { status: found.status, candidates: found.matches.map((m) => m.student_name) } };
      }
      const s = found.student;
      const params = [s.student_id];
      let subjFilter = '';
      if (subject) {
        params.push(`%${subject}%`);
        subjFilter = ` AND sub.subject_name ILIKE $${params.length}`;
      }
      const rows = await executeQuery(
        'academic',
        `SELECT s.student_id, s.student_name, c.class_name, e.exam_name,
                TO_CHAR(e.exam_date,'YYYY-MM-DD') AS exam_date, sub.subject_name,
                m.marks_obtained::float AS marks_obtained, m.maximum_marks::float AS maximum_marks
         FROM marks m
         JOIN students s ON m.student_id = s.student_id
         JOIN classes c ON s.class_id = c.class_id
         JOIN exams e ON m.exam_id = e.exam_id
         JOIN subjects sub ON m.subject_id = sub.subject_id
         WHERE m.student_id = $1${subjFilter}
         ORDER BY e.exam_date ASC, sub.subject_name ASC`,
        params
      );
      const masked = applyRoleMasking(rows, userRole);
      return {
        databasesUsed: ['academic'],
        rows: masked,
        chart: masked.length > 1 ? { type: 'bar', title: `Marks — ${s.student_name}`, xKey: 'exam_name', yKeys: ['marks_obtained'] } : { type: 'none' },
        summary: { status: 'unique', student_name: s.student_name, count: masked.length, sample: masked.slice(0, 20) },
        memoryPatch: { lastEntity: { type: 'student', record: { student_id: s.student_id, admission_number: s.admission_number, student_name: s.student_name } }, lastSubject: subject || null, lastDomain: 'academic' },
      };
    },
  },
  {
    name: 'get_student_attendance',
    group: 'student',
    humanLabel: 'Retrieving student attendance record',
    description: 'Returns attendance percentage, present/absent/late/excused counts, and recent absences for a specific student.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ student_name, attendance_percentage, present_sessions, absent_sessions, recentAbsences }',
    inputSchema: z.object({ student_query: z.string().min(2).max(100) }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: { student_query: { type: Type.STRING, description: 'Student name or admission number.' } },
      required: ['student_query'],
    },
    async handler({ student_query }) {
      const found = await resolveSingleStudent(student_query);
      if (found.status !== 'unique') {
        return { databasesUsed: ['academic'], rows: found.matches, summary: { status: found.status, candidates: found.matches.map((m) => m.student_name) } };
      }
      const s = found.student;
      const [aggRows, recentAbs] = await Promise.all([
        executeQuery(
          'attendance',
          `SELECT COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                  SUM(CASE WHEN status='Late' THEN 1 ELSE 0 END)::int AS late_sessions,
                  SUM(CASE WHEN status='Excused' THEN 1 ELSE 0 END)::int AS excused_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance WHERE student_id = $1`,
          [s.student_id]
        ),
        executeQuery(
          'attendance',
          `SELECT TO_CHAR(ses.attendance_date,'YYYY-MM-DD') AS absent_date, sa.remarks
           FROM student_attendance sa
           JOIN attendance_sessions ses ON sa.session_id = ses.session_id
           WHERE sa.student_id = $1 AND sa.status = 'Absent'
           ORDER BY ses.attendance_date DESC LIMIT 10`,
          [s.student_id]
        ),
      ]);
      const row = { student_id: s.student_id, admission_number: s.admission_number, student_name: s.student_name, class_name: s.class_name, section_name: s.section_name, ...(aggRows[0] || {}) };
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: [row],
        summary: { status: 'unique', ...row, recentAbsences: recentAbs },
        memoryPatch: { lastEntity: { type: 'student', record: { student_id: s.student_id, admission_number: s.admission_number, student_name: s.student_name } }, lastDomain: 'attendance' },
      };
    },
  },
  {
    name: 'compare_students',
    group: 'student',
    humanLabel: 'Comparing student records',
    description: 'Compares two students side-by-side on examination average and attendance percentage.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ rows: StudentComparison[2] }',
    inputSchema: z.object({ student_a: z.string().min(2).max(100), student_b: z.string().min(2).max(100) }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        student_a: { type: Type.STRING, description: 'First student name or admission number.' },
        student_b: { type: Type.STRING, description: 'Second student name or admission number.' },
      },
      required: ['student_a', 'student_b'],
    },
    async handler({ student_a, student_b }, { userRole }) {
      const [a, b] = await Promise.all([resolveSingleStudent(student_a), resolveSingleStudent(student_b)]);
      if (a.status !== 'unique') return { databasesUsed: ['academic'], rows: [], summary: { error: `Could not uniquely identify "${student_a}".` } };
      if (b.status !== 'unique') return { databasesUsed: ['academic'], rows: [], summary: { error: `Could not uniquely identify "${student_b}".` } };
      const rows = applyRoleMasking(await compareTwoStudents(a.student, b.student), userRole);
      return {
        databasesUsed: ['academic', 'attendance'],
        rows,
        chart: { type: 'bar', title: `${a.student.student_name} vs ${b.student.student_name}`, xKey: 'student_name', yKeys: ['average_marks', 'attendance_percentage'] },
        summary: { comparison: rows },
      };
    },
  },

  // ==================== ACADEMIC INTELLIGENCE ====================
  {
    name: 'get_ranked_students',
    group: 'academic',
    humanLabel: 'Checking academic performance rankings',
    description: 'Ranks students by marks (competition ranking with ties 1,1,3, excludes missing scores). Supports class/grade filter, subject filter, top-N, and ordinal rank lookup (e.g., rank_position=2 for second).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ totalEvaluated, rankType, rows: RankedStudent[] }',
    inputSchema: z.object({
      grade_number: z.string().max(4).optional(),
      subject: z.string().max(60).optional(),
      limit: z.number().int().min(1).max(50).optional().default(10),
      rank_position: z.number().int().min(1).max(100).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        grade_number: { type: Type.STRING, description: 'Optional grade number like "8", "9", "10", "11", or "12".' },
        subject: { type: Type.STRING, description: 'Optional subject name (e.g., Mathematics, Physics).' },
        limit: { type: Type.INTEGER, description: 'How many top students to return (default 10).' },
        rank_position: { type: Type.INTEGER, description: 'Optional 1-indexed rank position (e.g., 1 for first, 2 for second).' },
      },
    },
    async handler({ grade_number, subject, limit = 10, rank_position }) {
      const offset = rank_position ? rank_position - 1 : 0;
      const result = await getRankedStudents({
        gradeNumber: grade_number || null,
        subject: subject || null,
        limit: rank_position ? 5 : limit,
        offset,
      });
      const rows = rank_position && result.rows.length
        ? result.allRanked.filter((r) => r.rank === result.rows[0].rank)
        : result.rows.slice(0, limit);
      const top = rows[0] || null;
      return {
        databasesUsed: ['academic'],
        rows,
        chart: rows.length > 1 ? { type: 'bar', title: `Top Students${grade_number ? ` — Grade ${grade_number}` : ''}`, xKey: 'student_name', yKeys: ['average_marks'] } : { type: 'none' },
        summary: { totalEvaluated: result.totalEvaluated, rankType: result.rankType, rows },
        memoryPatch: {
          lastGradeNumber: grade_number || null,
          lastSubject: subject || null,
          lastDomain: 'academic',
          lastEntity: top ? { type: 'student', record: { student_id: top.student_id, admission_number: top.admission_number, student_name: top.student_name } } : null,
        },
      };
    },
  },
  {
    name: 'get_exam_results_summary',
    group: 'academic',
    humanLabel: 'Checking examination results',
    description: 'Returns exam statistics, pass/fail counts, class-wise or subject-wise averages, and students scoring below pass mark for the latest (or named) exam.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ exam, stats, classAverages, failingStudents }',
    inputSchema: z.object({
      exam_name: z.string().max(80).optional(),
      grade_number: z.string().max(4).optional(),
      subject: z.string().max(60).optional(),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
      pass_mark: z.number().min(0).max(100).optional().default(40),
      include_failing_students: z.boolean().optional().default(false),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        exam_name: { type: Type.STRING, description: 'Optional exam name substring (defaults to latest exam).' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        subject: { type: Type.STRING, description: 'Optional subject name.' },
        academic_year: { type: Type.STRING, description: 'Optional academic year like "2025-2026" or "2026-2027".' },
        pass_mark: { type: Type.NUMBER, description: 'Passing mark threshold (default 40).' },
        include_failing_students: { type: Type.BOOLEAN, description: 'True to return the list of students scoring below pass_mark.' },
      },
    },
    async handler({ exam_name, grade_number, subject, academic_year, pass_mark = 40, include_failing_students = false }, { userRole }) {
      const exConds = [];
      const exParams = [];
      if (exam_name) {
        exParams.push(`%${exam_name}%`);
        exConds.push(`exam_name ILIKE $${exParams.length}`);
      }
      if (academic_year) {
        exParams.push(academic_year);
        exConds.push(`academic_year = $${exParams.length}`);
      }
      const exWhere = exConds.length ? `WHERE ${exConds.join(' AND ')}` : '';
      const exams = await executeQuery(
        'academic',
        `SELECT exam_id, exam_name, TO_CHAR(exam_date,'YYYY-MM-DD') AS exam_date, academic_year FROM exams ${exWhere} ORDER BY exam_date DESC LIMIT 1`,
        exParams
      );
      if (!exams.length) return { databasesUsed: ['academic'], rows: [], summary: { error: 'No matching examination found.' } };
      const ex = exams[0];
      const params = [ex.exam_id, pass_mark];
      const conds = ['m.exam_id = $1'];
      if (grade_number) {
        params.push(`%Grade ${grade_number}%`);
        conds.push(`c.class_name ILIKE $${params.length}`);
      }
      if (subject) {
        params.push(`%${subject}%`);
        conds.push(`sub.subject_name ILIKE $${params.length}`);
      }
      const where = conds.join(' AND ');
      const [statsRow] = await executeQuery(
        'academic',
        `SELECT COUNT(DISTINCT m.student_id)::int AS students_evaluated,
                ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks,
                COUNT(DISTINCT CASE WHEN m.marks_obtained < $2 THEN m.student_id END)::int AS students_below_pass,
                ROUND((SUM(CASE WHEN m.marks_obtained >= $2 THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS pass_rate
         FROM marks m
         JOIN students s ON m.student_id = s.student_id
         JOIN classes c ON s.class_id = c.class_id
         JOIN subjects sub ON m.subject_id = sub.subject_id
         WHERE ${where}`,
        params
      );
      let rows = [];
      if (include_failing_students) {
        const failParams = [ex.exam_id, pass_mark];
        const fConds = ['m.exam_id = $1', 'm.marks_obtained < $2'];
        if (grade_number) { failParams.push(`%Grade ${grade_number}%`); fConds.push(`c.class_name ILIKE $${failParams.length}`); }
        if (subject) { failParams.push(`%${subject}%`); fConds.push(`sub.subject_name ILIKE $${failParams.length}`); }
        rows = applyRoleMasking(
          await executeQuery(
            'academic',
            `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name,
                    COUNT(*)::int AS subjects_below_pass,
                    ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks,
                    MIN(m.marks_obtained)::float AS lowest_mark
             FROM marks m
             JOIN students s ON m.student_id = s.student_id
             JOIN classes c ON s.class_id = c.class_id
             JOIN sections sec ON s.section_id = sec.section_id
             JOIN subjects sub ON m.subject_id = sub.subject_id
             WHERE ${fConds.join(' AND ')}
             GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
             ORDER BY lowest_mark ASC LIMIT 100`,
            failParams
          ),
          userRole
        );
      } else {
        const cParams = [ex.exam_id];
        const cWhere = ['m.exam_id = $1'];
        if (grade_number) { cParams.push(`%Grade ${grade_number}%`); cWhere.push(`c.class_name ILIKE $${cParams.length}`); }
        rows = await executeQuery(
          'academic',
          `SELECT c.class_name, COUNT(DISTINCT m.student_id)::int AS students_evaluated,
                  ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks
           FROM marks m JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id
           WHERE ${cWhere.join(' AND ')}
           GROUP BY c.class_name, c.class_id ORDER BY c.class_id ASC`,
          cParams
        );
      }
      return {
        databasesUsed: ['academic'],
        rows,
        chart: !include_failing_students && rows.length > 1 ? { type: 'bar', title: `Class Averages — ${ex.exam_name}`, xKey: 'class_name', yKeys: ['average_marks'] } : { type: 'none' },
        summary: { exam: ex, passMark: pass_mark, stats: statsRow, rowCount: rows.length, sample: rows.slice(0, 15) },
        memoryPatch: { lastExamName: ex.exam_name, lastGradeNumber: grade_number || null, lastSubject: subject || null, lastDomain: 'academic' },
      };
    },
  },
  {
    name: 'compare_examinations',
    group: 'academic',
    humanLabel: 'Comparing recent examinations',
    description: 'Compares the two most recent examinations (averages, pass rates, delta, top improvers, and declining students).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ previousExam, latestExam, averageDelta, topImprovers, declining }',
    inputSchema: z.object({ grade_number: z.string().max(4).optional() }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: { grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' } },
    },
    async handler({ grade_number }) {
      const cmp = await compareLastTwoExams({ gradeNumber: grade_number || null });
      if (cmp.insufficientData) return { databasesUsed: ['academic'], rows: [], summary: cmp };
      const rows = [
        { exam_name: cmp.previousExam.exam_name, exam_date: cmp.previousExam.exam_date, students_evaluated: cmp.previousExam.students_evaluated, average_marks: cmp.previousExam.average_marks, pass_rate: cmp.previousExam.pass_rate },
        { exam_name: cmp.latestExam.exam_name, exam_date: cmp.latestExam.exam_date, students_evaluated: cmp.latestExam.students_evaluated, average_marks: cmp.latestExam.average_marks, pass_rate: cmp.latestExam.pass_rate },
      ];
      return {
        databasesUsed: ['academic'],
        rows,
        chart: { type: 'bar', title: 'Last Two Examinations Comparison', xKey: 'exam_name', yKeys: ['average_marks', 'pass_rate'] },
        summary: cmp,
        memoryPatch: { lastGradeNumber: grade_number || null, lastDomain: 'academic' },
      };
    },
  },
  {
    name: 'get_assignments_summary',
    group: 'academic',
    humanLabel: 'Checking assignment submissions',
    description: 'Retrieves assignment submission status (Pending, Late, or Submitted) and completion rates.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ counts, rows }',
    inputSchema: z.object({
      status_filter: z.enum(['Pending', 'Late', 'Submitted', 'All']).optional().default('Pending'),
      grade_number: z.string().max(4).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        status_filter: { type: Type.STRING, description: 'Pending, Late, Submitted, or All.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
      },
    },
    async handler({ status_filter = 'Pending', grade_number }) {
      const conds = [];
      const params = [];
      if (status_filter !== 'All') {
        params.push(status_filter);
        conds.push(`sub.status = $${params.length}`);
      }
      if (grade_number) {
        params.push(`%Grade ${grade_number}%`);
        conds.push(`c.class_name ILIKE $${params.length}`);
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const [stats] = await executeQuery(
        'academic',
        `SELECT COUNT(*)::int AS total_submissions,
                SUM(CASE WHEN status='Submitted' THEN 1 ELSE 0 END)::int AS submitted,
                SUM(CASE WHEN status='Late' THEN 1 ELSE 0 END)::int AS late,
                SUM(CASE WHEN status='Pending' THEN 1 ELSE 0 END)::int AS pending,
                ROUND((SUM(CASE WHEN status IN ('Submitted','Late') THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS completion_rate
         FROM assignment_submissions`
      );
      const rows = await executeQuery(
        'academic',
        `SELECT s.student_id, s.student_name, c.class_name, a.title AS assignment_title,
                TO_CHAR(a.due_date,'YYYY-MM-DD') AS due_date, sub.status, sub.marks_awarded
         FROM assignment_submissions sub
         JOIN assignments a ON sub.assignment_id = a.assignment_id
         JOIN students s ON sub.student_id = s.student_id
         JOIN classes c ON s.class_id = c.class_id
         ${where}
         ORDER BY a.due_date DESC LIMIT 200`,
        params
      );
      return { databasesUsed: ['academic'], rows, summary: { stats, filteredCount: rows.length, sample: rows.slice(0, 15) } };
    },
  },

  // ==================== ATTENDANCE INTELLIGENCE ====================
  {
    name: 'get_daily_attendance',
    group: 'attendance',
    humanLabel: 'Retrieving attendance records',
    description: 'Checks attendance for a YYYY-MM-DD date, distinguishing holiday, weekend, unrecorded, and recorded sessions. Optionally pass status ("Present", "Absent", "Late", "Excused") to return the full list of matching students.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ status, date, dayName, totalRecorded, presentCount, absentCount, lateCount, excusedCount, attendanceRate, rows }',
    inputSchema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      grade_number: z.string().max(4).optional(),
      status: z.enum(['Present', 'Absent', 'Late', 'Excused']).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Target date in YYYY-MM-DD format.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        status: { type: Type.STRING, description: 'Optional: "Present", "Absent", "Late", or "Excused".' },
      },
      required: ['date'],
    },
    async handler({ date, grade_number, status }) {
      const check = validateIsoDate(date);
      if (!check.valid) return { databasesUsed: [], rows: [], summary: { invalidDate: true, error: check.error } };
      if (status) {
        const res = await getStudentsByAttendanceStatus(date, status, { gradeNumber: grade_number || null });
        return {
          databasesUsed: ['academic', 'attendance'],
          rows: res.students,
          summary: {
            status: res.status,
            date: res.date,
            dayName: res.dayName,
            holidayTitle: res.holidayTitle || null,
            latestDate: res.latestDate || null,
            totalRecorded: res.totalRecorded,
            presentCount: res.presentCount ?? 0,
            absentCount: res.absentCount ?? 0,
            lateCount: res.lateCount ?? 0,
            excusedCount: res.excusedCount ?? 0,
            attendanceRate: res.attendanceRate ?? null,
            filterStatus: status,
            matchingCount: res.students.length,
            sample: res.students.slice(0, 15),
          },
          memoryPatch: {
            lastDate: date,
            lastGradeNumber: grade_number || null,
            lastDomain: 'attendance',
            lastStatusFilter: status,
            lastTiedGrades: null,
            lastStudentIds: res.students.map((r) => Number(r.student_id)).filter(Boolean),
          },
        };
      }
      const res = await getDailyAttendanceSummary(date, { gradeNumber: grade_number || null });
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: res.absentStudents || [],
        summary: {
          status: res.status,
          date: res.date,
          dayName: res.dayName,
          holidayTitle: res.holidayTitle || null,
          latestDate: res.latestDate || null,
          totalRecorded: res.totalRecorded,
          presentCount: res.presentCount ?? 0,
          absentCount: res.absentCount ?? 0,
          lateCount: res.lateCount ?? 0,
          excusedCount: res.excusedCount ?? 0,
          attendanceRate: res.attendanceRate ?? null,
          allPresent: res.allPresent ?? false,
          sampleAbsent: (res.absentStudents || []).slice(0, 15),
        },
        memoryPatch: {
          lastDate: date,
          lastGradeNumber: grade_number || null,
          lastDomain: 'attendance',
          lastStatusFilter: 'Absent',
          lastTiedGrades: null,
          lastStudentIds: (res.absentStudents || []).map((r) => Number(r.student_id)).filter(Boolean),
        },
      };
    },
  },
  {
    name: 'get_attendance_trends',
    group: 'attendance',
    humanLabel: 'Analyzing attendance trends',
    description: 'Returns monthly attendance summaries (all months, or a specific YYYY-MM month like "2026-12").',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ rows: MonthlyAttendance[] }',
    inputSchema: z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        month: { type: Type.STRING, description: 'Optional YYYY-MM month filter, e.g. "2026-12".' },
        academic_year: { type: Type.STRING, description: 'Optional academic year filter, e.g. "2025-2026" or "2026-2027".' },
      },
    },
    async handler({ month, academic_year } = {}) {
      if (academic_year && !month) {
        const rows = await executeQuery(
          'attendance',
          `SELECT TO_CHAR(s.attendance_date, 'YYYY-MM') AS month,
                  COUNT(*)::int AS total_records,
                  SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
                  SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
                  ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_rate
           FROM student_attendance sa
           JOIN attendance_sessions s ON sa.session_id = s.session_id
           JOIN academic_years ay ON s.academic_year_id = ay.academic_year_id
           WHERE ay.year_name = $1
           GROUP BY TO_CHAR(s.attendance_date, 'YYYY-MM')
           ORDER BY month ASC`,
          [academic_year]
        );
        return {
          databasesUsed: ['attendance'],
          rows,
          chart: { type: 'line', title: `Monthly Attendance Rate (%) — ${academic_year}`, xKey: 'month', yKeys: ['attendance_rate'] },
          summary: { months: rows.length, academic_year, targetMonth: null, rows },
          memoryPatch: { lastDomain: 'attendance', lastAcademicYear: academic_year },
        };
      }
      const rows = await getMonthlyAttendanceSummary({ month: month || null });
      return {
        databasesUsed: ['attendance'],
        rows,
        chart: { type: 'line', title: 'Monthly Attendance Rate (%)', xKey: 'month', yKeys: ['attendance_rate'] },
        summary: { months: rows.length, targetMonth: month || null, rows },
        memoryPatch: { lastDomain: 'attendance' },
      };
    },
  },
  {
    name: 'compare_grades_performance',
    group: 'academic',
    humanLabel: 'Comparing grades across attendance and academics',
    description: 'Compares two grades (e.g., Grade 10 vs Grade 12) across attendance percentage and valid examination performance.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ rows: GradeComparison[] }',
    inputSchema: z.object({
      grade_a: z.string().min(1).max(4),
      grade_b: z.string().min(1).max(4),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        grade_a: { type: Type.STRING, description: 'First grade number, e.g. "10".' },
        grade_b: { type: Type.STRING, description: 'Second grade number, e.g. "12".' },
        academic_year: { type: Type.STRING, description: 'Optional academic year, e.g. "2026-2027".' },
      },
      required: ['grade_a', 'grade_b'],
    },
    async handler({ grade_a, grade_b, academic_year }, { userRole }) {
      const acParams = [`%Grade ${grade_a}%`, `%Grade ${grade_b}%`];
      if (academic_year) acParams.push(academic_year);
      const examJoin = academic_year ? `LEFT JOIN exams e ON m.exam_id = e.exam_id AND e.academic_year = $3` : '';
      const examExpr = academic_year
        ? `ROUND(AVG(CASE WHEN e.exam_id IS NOT NULL AND m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN (m.marks_obtained::numeric / m.maximum_marks) * 100 END)::numeric, 2)::float`
        : `ROUND(AVG(CASE WHEN m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN (m.marks_obtained::numeric / m.maximum_marks) * 100 END)::numeric, 2)::float`;

      const gradeRows = await executeQuery(
        'academic',
        `SELECT c.class_id, c.class_name,
                COUNT(DISTINCT s.student_id)::int AS students,
                ${examExpr} AS exam_average_pct
         FROM classes c
         LEFT JOIN students s ON c.class_id = s.class_id
         LEFT JOIN marks m ON s.student_id = m.student_id
         ${examJoin}
         WHERE c.class_name ILIKE $1 OR c.class_name ILIKE $2
         GROUP BY c.class_id, c.class_name
         ORDER BY c.class_id`,
        acParams
      );
      if (!gradeRows.length) {
        return { databasesUsed: ['academic'], rows: [], summary: { grade_a, grade_b, count: 0 } };
      }
      const classIds = gradeRows.map((g) => Number(g.class_id));
      const [attRows, facRows, stuClassRows] = await Promise.all([
        executeQuery(
          'attendance',
          `SELECT s.class_id,
                  COUNT(sa.attendance_id)::int AS total_records,
                  SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
                  SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
                  ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(sa.attendance_id), 0)) * 100, 2)::float AS attendance_pct
           FROM attendance_sessions s
           JOIN student_attendance sa ON s.session_id = sa.session_id
           WHERE s.class_id = ANY($1::int[])
           GROUP BY s.class_id`,
          [classIds]
        ),
        executeQuery(
          'academic',
          `SELECT class_id, COUNT(DISTINCT teacher_id)::int AS faculty_count
           FROM teacher_subjects WHERE class_id = ANY($1::int[])
           GROUP BY class_id`,
          [classIds]
        ),
        executeQuery(
          'academic',
          `SELECT student_id, class_id FROM students WHERE class_id = ANY($1::int[])`,
          [classIds]
        ),
      ]);

      const dbs = ['academic', 'attendance'];
      const feeByClass = new Map();
      if (canAccessFinance(userRole) && stuClassRows.length) {
        dbs.push('finance');
        const stuClassMap = new Map(stuClassRows.map((s) => [Number(s.student_id), Number(s.class_id)]));
        const stuIds = stuClassRows.map((s) => Number(s.student_id));
        const feeRows = await executeQuery(
          'finance',
          `SELECT sf.student_id, SUM(sf.total_fee) AS billed, SUM(sf.paid_amount) AS collected, SUM(sf.total_fee - sf.paid_amount) AS outstanding
           FROM student_fees sf
           ${academic_year ? 'JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id AND fs.academic_year = ?' : ''}
           WHERE sf.student_id IN (${stuIds.map(() => '?').join(',')})
           GROUP BY sf.student_id`,
          academic_year ? [academic_year, ...stuIds] : stuIds
        );
        for (const f of feeRows) {
          const cid = stuClassMap.get(Number(f.student_id));
          if (!cid) continue;
          const prev = feeByClass.get(cid) || { fee_billed: 0, fee_collected: 0, fee_outstanding: 0 };
          prev.fee_billed += Number(f.billed || 0);
          prev.fee_collected += Number(f.collected || 0);
          prev.fee_outstanding += Number(f.outstanding || 0);
          feeByClass.set(cid, prev);
        }
      }

      const aMap = new Map(attRows.map((a) => [Number(a.class_id), a]));
      const fMap = new Map(facRows.map((f) => [Number(f.class_id), Number(f.faculty_count)]));
      const rows = gradeRows.map((g) => {
        const cid = Number(g.class_id);
        const fin = feeByClass.get(cid);
        return {
          class_name: g.class_name,
          students: g.students,
          attendance_pct: aMap.get(cid)?.attendance_pct ?? null,
          absent_count: aMap.get(cid)?.absent_count ?? 0,
          exam_average_pct: g.exam_average_pct ?? null,
          faculty_count: fMap.get(cid) ?? 0,
          ...(fin || {}),
        };
      });
      return {
        databasesUsed: dbs,
        rows,
        chart: { type: 'bar', title: `Grade ${grade_a} vs Grade ${grade_b} Comparison (%)`, xKey: 'class_name', yKeys: ['attendance_pct', 'exam_average_pct'] },
        summary: { grade_a, grade_b, academic_year: academic_year || 'all', rows },
        memoryPatch: { lastDomain: 'academic', lastStudentIds: [], lastTiedGrades: null },
      };
    },
  },
  {
    name: 'get_low_attendance_students',
    group: 'attendance',
    humanLabel: 'Checking low attendance students',
    description: 'Finds students whose recorded attendance percentage is below a given threshold (default 75%).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ count, threshold, rows: StudentAttendance[] }',
    inputSchema: z.object({
      threshold: z.number().min(1).max(100).optional().default(75),
      grade_number: z.string().max(4).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        threshold: { type: Type.NUMBER, description: 'Attendance % threshold (default 75).' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
      },
    },
    async handler({ threshold = 75, grade_number }) {
      const acParams = [];
      let acWhere = '';
      if (grade_number) {
        acParams.push(`%Grade ${grade_number}%`);
        acWhere = 'WHERE c.class_name ILIKE $1';
      }
      const [students, attRows] = await Promise.all([
        executeQuery(
          'academic',
          `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
           FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id ${acWhere}`,
          acParams
        ),
        executeQuery(
          'attendance',
          `SELECT student_id, COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance
           GROUP BY student_id
           HAVING (SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100 < $1
           ORDER BY attendance_percentage ASC`,
          [threshold]
        ),
      ]);
      const stMap = new Map(students.map((s) => [Number(s.student_id), s]));
      const rows = attRows
        .filter((a) => stMap.has(Number(a.student_id)))
        .map((a) => ({ ...stMap.get(Number(a.student_id)), ...a }));
      return {
        databasesUsed: ['academic', 'attendance'],
        rows,
        chart: rows.length > 1 ? { type: 'bar', title: `Students Below ${threshold}% Attendance`, xKey: 'student_name', yKeys: ['attendance_percentage'] } : { type: 'none' },
        summary: { count: rows.length, threshold, sample: rows.slice(0, 15) },
        memoryPatch: { lastGradeNumber: grade_number || null, lastDomain: 'attendance' },
      };
    },
  },
  {
    name: 'get_attendance_extremes',
    group: 'attendance',
    humanLabel: 'Finding attendance extremes',
    description: 'Finds the lowest ("asc") or highest ("desc") attendance or absence count by day, month, class, or student (with exact tie handling).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ groupBy, direction, sortBy, totalEvaluated, extremeValue, rows }',
    inputSchema: z.object({
      group_by: z.enum(['day', 'month', 'class', 'student']),
      direction: z.enum(['asc', 'desc']),
      grade_number: z.string().max(4).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sort_by: z.enum(['attendance_percentage', 'absent_count']).optional().default('attendance_percentage'),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        group_by: { type: Type.STRING, description: '"day", "month", "class", or "student".' },
        direction: { type: Type.STRING, description: '"asc" for lowest/least, "desc" for highest/best.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date filter when group_by is "class".' },
        sort_by: { type: Type.STRING, description: '"attendance_percentage" (default) or "absent_count" (use for highest absences / absenteeism).' },
      },
      required: ['group_by', 'direction'],
    },
    async handler({ group_by, direction, grade_number, date, sort_by = 'attendance_percentage' }) {
      const res =
        group_by === 'student'
          ? await getStudentAttendanceExtremes({ gradeNumber: grade_number || null, direction, sortBy: sort_by })
          : await getAttendanceExtremesByDimension({ groupBy: group_by, direction, gradeNumber: grade_number || null, date: date || null, sortBy: sort_by });
      const singleClassGrade =
        group_by === 'class' && res.rows.length === 1
          ? String(res.rows[0].class_name || '').match(/(\d+)/)?.[1] || null
          : null;
      return {
        databasesUsed: group_by === 'day' || group_by === 'month' ? ['attendance'] : ['academic', 'attendance'],
        rows: res.rows,
        summary: { groupBy: group_by, direction, sortBy: sort_by, date: date || null, ...res },
        memoryPatch: {
          lastDomain: 'attendance',
          lastGroupBy: group_by,
          lastDirection: direction,
          lastGradeNumber: singleClassGrade || grade_number || null,
          lastDate: date || (group_by === 'day' && res.rows.length === 1 ? res.rows[0].attendance_date : null),
          lastStatusFilter: sort_by === 'absent_count' ? 'Absent' : null,
          lastTiedGrades: group_by === 'class' && res.rows.length > 1 ? res.rows.map((r) => r.class_name) : null,
          lastStudentIds: group_by === 'class' ? [] : undefined,
          lastEntity: group_by === 'student' && res.rows.length === 1 ? { type: 'student', record: { student_id: res.rows[0].student_id, admission_number: res.rows[0].admission_number, student_name: res.rows[0].student_name } } : null,
        },
      };
    },
  },
  {
    name: 'compare_attendance_dates',
    group: 'attendance',
    humanLabel: 'Comparing attendance between dates',
    description: 'Compares daily attendance totals, absences, and attendance rates between two specific YYYY-MM-DD dates.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ dateA, dateB, rateDelta, rows }',
    inputSchema: z.object({
      date_a: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      date_b: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      grade_number: z.string().max(4).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        date_a: { type: Type.STRING, description: 'First date in YYYY-MM-DD.' },
        date_b: { type: Type.STRING, description: 'Second date in YYYY-MM-DD.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
      },
      required: ['date_a', 'date_b'],
    },
    async handler({ date_a, date_b, grade_number }) {
      const checkA = validateIsoDate(date_a);
      if (!checkA.valid) return { databasesUsed: [], rows: [], summary: { invalidDate: true, error: checkA.error } };
      const checkB = validateIsoDate(date_b);
      if (!checkB.valid) return { databasesUsed: [], rows: [], summary: { invalidDate: true, error: checkB.error } };
      const cmp = await compareAttendanceBetweenDates(date_a, date_b, { gradeNumber: grade_number || null });
      const rows = [cmp.dateA, cmp.dateB].map((d) => ({
        date: d.date,
        day_name: d.dayName,
        status: d.status,
        total_recorded: d.totalRecorded ?? 0,
        present_count: d.presentCount ?? 0,
        absent_count: d.absentCount ?? 0,
        attendance_rate: d.attendanceRate ?? null,
      }));
      return {
        databasesUsed: grade_number ? ['academic', 'attendance'] : ['attendance'],
        rows,
        chart: { type: 'bar', title: 'Attendance Rate Comparison (%)', xKey: 'date', yKeys: ['attendance_rate'] },
        summary: cmp,
        memoryPatch: {
          lastDomain: 'attendance',
          lastDate: date_b,
          lastWorseDate: cmp.worseDate || null,
          lastComparedDates: [date_a, date_b],
          lastGradeNumber: grade_number || null,
          lastTiedGrades: null,
        },
      };
    },
  },
  {
    name: 'compare_attendance_months',
    group: 'attendance',
    humanLabel: 'Comparing monthly attendance',
    description: 'Compares attendance counts, absences, and attendance rates between two YYYY-MM months (e.g., 2026-11 vs 2026-12).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ monthA, monthB, rows }',
    inputSchema: z.object({
      month_a: z.string().regex(/^\d{4}-\d{2}$/),
      month_b: z.string().regex(/^\d{4}-\d{2}$/),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        month_a: { type: Type.STRING, description: 'First month in YYYY-MM.' },
        month_b: { type: Type.STRING, description: 'Second month in YYYY-MM.' },
      },
      required: ['month_a', 'month_b'],
    },
    async handler({ month_a, month_b }) {
      const [rowsA, rowsB] = await Promise.all([
        getMonthlyAttendanceSummary({ month: month_a }),
        getMonthlyAttendanceSummary({ month: month_b }),
      ]);
      const a = rowsA[0] || { month: month_a, total_records: 0, present_count: 0, absent_count: 0, late_count: 0, excused_count: 0, attendance_rate: null };
      const b = rowsB[0] || { month: month_b, total_records: 0, present_count: 0, absent_count: 0, late_count: 0, excused_count: 0, attendance_rate: null };
      const absenceDelta = Number(b.absent_count || 0) - Number(a.absent_count || 0);
      return {
        databasesUsed: ['attendance'],
        rows: [a, b],
        chart: { type: 'bar', title: 'Monthly Attendance Comparison', xKey: 'month', yKeys: ['absent_count', 'present_count'] },
        summary: { monthA: a, monthB: b, absenceDelta },
        memoryPatch: { lastDomain: 'attendance' },
      };
    },
  },
  {
    name: 'get_subject_performance',
    group: 'academic',
    humanLabel: 'Analyzing subject-wise average marks',
    description: 'Ranks school subjects by average examination percentage and marks (highest or lowest).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ direction, gradeNumber, rows }',
    inputSchema: z.object({
      grade_number: z.string().max(4).optional(),
      direction: z.enum(['desc', 'asc']).optional().default('desc'),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        direction: { type: Type.STRING, description: '"desc" for highest average (default), "asc" for lowest.' },
      },
    },
    async handler({ grade_number, direction = 'desc' }) {
      const rows = await getSubjectPerformanceRanking({ gradeNumber: grade_number || null, direction });
      return {
        databasesUsed: ['academic'],
        rows,
        chart: rows.length ? { type: 'bar', title: 'Subject-wise Average Percentage (%)', xKey: 'subject_name', yKeys: ['average_percentage'] } : { type: 'none' },
        summary: { direction, gradeNumber: grade_number || null, count: rows.length },
        memoryPatch: { lastDomain: 'academic', lastGradeNumber: grade_number || null, lastStudentIds: [], lastTiedGrades: null },
      };
    },
  },

  // ==================== FINANCE INTELLIGENCE ====================
  {
    name: 'get_student_fee_summary',
    group: 'finance',
    humanLabel: 'Checking student fee records',
    description: 'Returns student fee balances (overall totals, class-wise collection, pending/overdue students list, or a specific student payment history). Restricted to admin and accountant.',
    requiredRoles: FINANCE_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ summary, rows }',
    inputSchema: z.object({
      mode: z.enum(['overview', 'by_class', 'pending_list', 'pending_with_attendance', 'student']).optional().default('overview'),
      student_query: z.string().max(100).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: '"overview", "by_class", "pending_list", "pending_with_attendance", or "student".' },
        student_query: { type: Type.STRING, description: 'Required when mode is "student".' },
      },
    },
    async handler({ mode = 'overview', student_query }) {
      if (mode === 'by_class') {
        const [classes, finRows] = await Promise.all([
          executeQuery('academic', 'SELECT class_id, class_name FROM classes ORDER BY class_id'),
          executeQuery(
            'finance',
            `SELECT fs.class_id,
                    COALESCE(SUM(sf.total_fee),0) AS total_billed,
                    COALESCE(SUM(sf.paid_amount),0) AS collected_amount,
                    COALESCE(SUM(sf.total_fee - sf.paid_amount),0) AS pending_amount
             FROM student_fees sf JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
             GROUP BY fs.class_id ORDER BY fs.class_id`
          ),
        ]);
        const cMap = new Map(classes.map((c) => [Number(c.class_id), c.class_name]));
        const rows = finRows.map((r) => ({ class_id: r.class_id, class_name: cMap.get(Number(r.class_id)) || `Class ${r.class_id}`, total_billed: Number(r.total_billed), collected_amount: Number(r.collected_amount), pending_amount: Number(r.pending_amount) }));
        return {
          databasesUsed: ['academic', 'finance'],
          rows,
          chart: { type: 'bar', title: 'Fee Collection by Class', xKey: 'class_name', yKeys: ['collected_amount', 'pending_amount'] },
          summary: { byClass: rows },
          memoryPatch: { lastDomain: 'finance' },
        };
      }
      if (mode === 'pending_list') {
        const [students, feeRows] = await Promise.all([
          executeQuery('academic', 'SELECT s.student_id, s.admission_number, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id'),
          executeQuery(
            'finance',
            `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount,
                    SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status
             FROM student_fees WHERE payment_status IN ('Pending','Partial','Overdue')
             GROUP BY student_id ORDER BY balance_due DESC`
          ),
        ]);
        const sMap = new Map(students.map((s) => [Number(s.student_id), s]));
        const rows = feeRows.map((f) => ({ ...sMap.get(Number(f.student_id)), total_fee: Number(f.total_fee), paid_amount: Number(f.paid_amount), balance_due: Number(f.balance_due), payment_status: f.payment_status }));
        const totalPending = rows.reduce((sum, r) => sum + r.balance_due, 0);
        return {
          databasesUsed: ['academic', 'finance'],
          rows,
          summary: { pendingStudentCount: rows.length, totalPending, sample: rows.slice(0, 15) },
          memoryPatch: { lastDomain: 'finance' },
        };
      }
      if (mode === 'pending_with_attendance') {
        const [students, feeRows, attRows] = await Promise.all([
          executeQuery('academic', 'SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id'),
          executeQuery(
            'finance',
            `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount,
                    SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status
             FROM student_fees WHERE payment_status IN ('Pending','Partial','Overdue')
             GROUP BY student_id HAVING SUM(total_fee - paid_amount) > 0
             ORDER BY balance_due DESC`
          ),
          executeQuery(
            'attendance',
            `SELECT student_id, COUNT(*)::int AS total_sessions,
                    SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                    ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
             FROM student_attendance GROUP BY student_id`
          ),
        ]);
        const sMap = new Map(students.map((s) => [Number(s.student_id), s]));
        const aMap = new Map(attRows.map((a) => [Number(a.student_id), a]));
        const rows = feeRows.map((f) => {
          const st = sMap.get(Number(f.student_id)) || {};
          const att = aMap.get(Number(f.student_id));
          return {
            student_id: Number(f.student_id),
            admission_number: st.admission_number || '',
            student_name: st.student_name || `Student #${f.student_id}`,
            class_name: st.class_name || '',
            section_name: st.section_name || '',
            balance_due: Number(f.balance_due),
            payment_status: f.payment_status,
            attendance_percentage: att?.attendance_percentage ?? null,
          };
        });
        const totalPending = rows.reduce((sum, r) => sum + r.balance_due, 0);
        return {
          databasesUsed: ['academic', 'finance', 'attendance'],
          rows,
          summary: { withAttendance: true, pendingStudentCount: rows.length, totalPending, sample: rows.slice(0, 15) },
          memoryPatch: { lastDomain: 'finance', lastStudentIds: rows.map((r) => r.student_id) },
        };
      }
      if (mode === 'student' && student_query) {
        const found = await resolveSingleStudent(student_query);
        if (found.status !== 'unique') return { databasesUsed: ['academic'], rows: [], summary: { status: found.status } };
        const s = found.student;
        const [fees, payments] = await Promise.all([
          executeQuery('finance', 'SELECT fee_id, total_fee, paid_amount, (total_fee - paid_amount) AS balance_due, DATE_FORMAT(due_date,"%Y-%m-%d") AS due_date, payment_status FROM student_fees WHERE student_id = ? ORDER BY due_date DESC', [s.student_id]),
          executeQuery('finance', 'SELECT p.payment_id, p.amount_paid, p.payment_method, DATE_FORMAT(p.payment_date,"%Y-%m-%d") AS payment_date, p.transaction_reference FROM payments p JOIN student_fees sf ON p.fee_id = sf.fee_id WHERE sf.student_id = ? ORDER BY p.payment_date DESC', [s.student_id]),
        ]);
        return { databasesUsed: ['academic', 'finance'], rows: fees, summary: { student_name: s.student_name, fees, payments } };
      }
      const overview = await getOutstandingFeeSummary();
      return {
        databasesUsed: ['finance'],
        rows: overview.byStatus,
        summary: overview,
        memoryPatch: { lastDomain: 'finance' },
      };
    },
  },
  {
    name: 'get_monthly_fee_collection',
    group: 'finance',
    humanLabel: 'Calculating monthly fee collections',
    description: 'Returns monthly fee collections (all 12 months) and compares a target month (YYYY-MM) against the previous month. Restricted to admin and accountant.',
    requiredRoles: FINANCE_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ targetMonth, current, previous, delta, monthly }',
    inputSchema: z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        month: { type: Type.STRING, description: 'Optional month in YYYY-MM format.' },
        academic_year: { type: Type.STRING, description: 'Optional academic year like "2025-2026" or "2026-2027".' },
      },
    },
    async handler({ month, academic_year }) {
      if (academic_year && !month) {
        const rows = await executeQuery(
          'finance',
          `SELECT ay.year_name AS academic_year,
                  COUNT(DISTINCT sf.fee_id) AS fee_records,
                  COALESCE(SUM(sf.total_fee), 0) AS total_billed,
                  COALESCE(SUM(sf.paid_amount), 0) AS total_collected,
                  COALESCE(SUM(sf.total_fee - sf.paid_amount), 0) AS total_outstanding
           FROM student_fees sf
           JOIN academic_years ay ON sf.academic_year_id = ay.academic_year_id
           WHERE ay.year_name = ?
           GROUP BY ay.year_name`,
          [academic_year]
        );
        return {
          databasesUsed: ['finance'],
          rows,
          chart: { type: 'none' },
          summary: { academic_year, ...(rows[0] || { fee_records: 0, total_billed: 0, total_collected: 0, total_outstanding: 0 }) },
          memoryPatch: { lastDomain: 'finance', lastAcademicYear: academic_year },
        };
      }
      const data = await getMonthlyFeeCollection(month || null);
      return {
        databasesUsed: ['finance'],
        rows: data.monthly || [],
        chart: { type: 'bar', title: 'Monthly Fee Collection', xKey: 'month', yKeys: ['collected_amount'] },
        summary: data,
        memoryPatch: { lastDomain: 'finance' },
      };
    },
  },
  {
    name: 'get_faculty_salary_status',
    group: 'finance',
    humanLabel: 'Checking faculty salary records',
    description: 'Returns unpaid salary records (Pending, Partial, Overdue) across all months, or payroll summary for a month. Restricted to admin and accountant.',
    requiredRoles: FINANCE_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ summary, unpaidCount, uniqueTeachers, totalDue, rows }',
    inputSchema: z.object({
      only_unpaid: z.boolean().optional().default(true),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        only_unpaid: { type: Type.BOOLEAN, description: 'True for Pending/Partial/Overdue only.' },
        month: { type: Type.STRING, description: 'Optional YYYY-MM filter.' },
      },
    },
    async handler({ only_unpaid = true, month }) {
      const conds = [];
      const params = [];
      if (only_unpaid) conds.push("payment_status IN ('Pending','Partial','Overdue')");
      if (month) { params.push(month); conds.push('salary_month = ?'); }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const [salRows, teachers, payroll] = await Promise.all([
        executeQuery('finance', `SELECT salary_id, teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status FROM faculty_salaries ${where} ORDER BY salary_month ASC, salary_due DESC LIMIT 250`, params),
        executeQuery('academic', 'SELECT teacher_id, teacher_name, qualification FROM teachers'),
        getFacultySalarySummary(month || null),
      ]);
      const tMap = new Map(teachers.map((t) => [Number(t.teacher_id), t]));
      const rows = salRows.map((s) => ({
        salary_id: s.salary_id,
        teacher_id: s.teacher_id,
        teacher_name: tMap.get(Number(s.teacher_id))?.teacher_name || `Teacher #${s.teacher_id}`,
        salary_month: s.salary_month,
        net_salary: Number(s.net_salary),
        paid_amount: Number(s.paid_amount),
        salary_due: Number(s.salary_due),
        payment_status: s.payment_status,
      }));
      return {
        databasesUsed: ['finance', 'academic'],
        rows,
        summary: {
          payroll,
          recordCount: rows.length,
          uniqueTeachers: new Set(rows.map((r) => r.teacher_id)).size,
          totalDue: rows.reduce((sum, r) => sum + r.salary_due, 0),
          sample: rows.slice(0, 15),
        },
        memoryPatch: { lastDomain: 'finance' },
      };
    },
  },

  // ==================== TEACHER & ADMIN INTELLIGENCE ====================
  {
    name: 'get_teacher_directory_and_schedule',
    group: 'teacher_admin',
    humanLabel: 'Checking faculty assignments and workload',
    description: 'Looks up teachers by name, subject, or grade (handles/class-teacher/timetable requests, noting bell timings are absent) and optionally includes teacher attendance & allotted vs taken sessions.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ rows, hasPeriodTimings, note }',
    inputSchema: z.object({
      teacher_name: z.string().max(100).optional(),
      subject: z.string().max(60).optional(),
      grade_number: z.string().max(4).optional(),
      include_workload: z.boolean().optional().default(false),
      only_under_allotted: z.boolean().optional().default(false),
      multi_grade_only: z.boolean().optional().default(false),
      sort_by_grades: z.boolean().optional().default(false),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        teacher_name: { type: Type.STRING, description: 'Optional teacher name.' },
        subject: { type: Type.STRING, description: 'Optional subject name.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        include_workload: { type: Type.BOOLEAN, description: 'True to include teacher attendance and allotted vs taken sessions.' },
        only_under_allotted: { type: Type.BOOLEAN, description: 'True to filter only teachers whose taken sessions are fewer than allotted sessions.' },
        multi_grade_only: { type: Type.BOOLEAN, description: 'True to filter only teachers who teach multiple grades/classes.' },
        sort_by_grades: { type: Type.BOOLEAN, description: 'True to sort teachers by number of assigned grades descending.' },
      },
    },
    async handler({ teacher_name, subject, grade_number, include_workload = false, only_under_allotted = false, multi_grade_only = false, sort_by_grades = false }) {
      if (!include_workload && !multi_grade_only && grade_number && !teacher_name && !subject) {
        const sched = await getClassOrTeacherSchedule({ gradeNumber: grade_number });
        return {
          databasesUsed: ['academic'],
          rows: sched.rows,
          summary: sched,
          memoryPatch: { lastDomain: 'faculty', lastGradeNumber: grade_number, lastDate: null, lastStudentIds: [], lastTiedGrades: null },
        };
      }
      const conds = [];
      const params = [];
      const cleanTeacherName = teacher_name ? teacher_name.replace(/^\s*(?:dr|prof|professor|mr|mrs|ms)\.?\s+/i, '').trim() : '';
      if (cleanTeacherName) { params.push(`%${cleanTeacherName}%`); conds.push(`t.teacher_name ILIKE $${params.length}`); }
      if (subject) { params.push(`%${subject}%`); conds.push(`sub.subject_name ILIKE $${params.length}`); }
      if (grade_number) { params.push(`%Grade ${grade_number}%`); conds.push(`c.class_name ILIKE $${params.length}`); }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      let rows = await executeQuery(
        'academic',
        `SELECT t.teacher_id, t.teacher_name, t.email, t.phone, t.qualification,
                COUNT(DISTINCT c.class_id)::int AS grade_count,
                COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subject_name,
                COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught
         FROM teachers t
         LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id
         LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id
         LEFT JOIN classes c ON ts.class_id = c.class_id
         ${where}
         GROUP BY t.teacher_id, t.teacher_name, t.email, t.phone, t.qualification
         ORDER BY t.teacher_id ASC`,
        params
      );
      if (multi_grade_only) {
        rows = rows.filter((r) => Number(r.grade_count || 0) > 1);
      }
      if (include_workload && rows.length) {
        const ids = rows.map((r) => Number(r.teacher_id));
        const att = await executeQuery(
          'attendance',
          `SELECT teacher_id, COUNT(*)::int AS days_recorded,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS days_present,
                  SUM(sessions_allotted)::int AS total_allotted_sessions,
                  SUM(sessions_taken)::int AS total_sessions_taken,
                  ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted),0))*100,2)::float AS session_completion_pct
           FROM teacher_attendance WHERE teacher_id = ANY($1::int[])
           GROUP BY teacher_id`,
          [ids]
        );
        const aMap = new Map(att.map((a) => [Number(a.teacher_id), a]));
        let merged = rows.map((r) => ({ ...r, ...(aMap.get(Number(r.teacher_id)) || {}) }));
        if (only_under_allotted) {
          merged = merged.filter((r) => Number(r.total_sessions_taken || 0) < Number(r.total_allotted_sessions || 0));
        }
        if (sort_by_grades) {
          merged.sort((a, b) => Number(b.grade_count || 0) - Number(a.grade_count || 0) || Number(b.total_sessions_taken || 0) - Number(a.total_sessions_taken || 0));
        }
        return {
          databasesUsed: ['academic', 'attendance'],
          rows: merged,
          chart: { type: 'bar', title: 'Faculty Sessions: Taken vs Allotted', xKey: 'teacher_name', yKeys: ['total_sessions_taken', 'total_allotted_sessions'] },
          summary: { count: merged.length, onlyUnderAllotted: only_under_allotted, multiGradeOnly: multi_grade_only, sortByGrades: sort_by_grades, rows: merged },
          memoryPatch: { lastDomain: 'faculty', lastDate: null, lastStudentIds: [], lastTiedGrades: null },
        };
      }
      return {
        databasesUsed: ['academic'],
        rows,
        summary: {
          count: rows.length,
          multiGradeOnly: multi_grade_only,
          hasHomeroomTeacherColumn: false,
          hasPeriodTimings: false,
          rows,
        },
        memoryPatch: { lastDomain: 'faculty', lastDate: null, lastStudentIds: [], lastTiedGrades: null },
      };
    },
  },
  {
    name: 'get_school_overview_and_modules',
    group: 'teacher_admin',
    humanLabel: 'Checking school modules and calendar',
    description: 'Queries library issues (including Overdue), transport routes/allocations, school events/holidays, discipline/achievements, or overall school enrollment counts.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ module, rows, summary }',
    inputSchema: z.object({
      module: z.enum(['overview', 'library_overdue', 'library_all', 'transport', 'events', 'discipline', 'leave_requests']),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        module: { type: Type.STRING, description: 'One of: overview, library_overdue, library_all, transport, events, discipline, leave_requests.' },
        academic_year: { type: Type.STRING, description: 'Optional academic year like "2025-2026", "2026-2027", or "2027-2028".' },
      },
      required: ['module'],
    },
    async handler({ module, academic_year }) {
      if (module === 'overview') {
        const targetYearQuery = academic_year
          ? executeQuery(
              'academic',
              `SELECT COUNT(*)::int AS active_enrollments
               FROM student_enrollments se
               JOIN academic_years ay ON se.academic_year_id = ay.academic_year_id
               WHERE ay.year_name = $1`,
              [academic_year]
            )
          : executeQuery(
              'academic',
              `SELECT COUNT(*)::int AS active_enrollments
               FROM student_enrollments se
               JOIN academic_years ay ON se.academic_year_id = ay.academic_year_id
               WHERE ay.status = 'Active' AND se.enrollment_status = 'Active'`
            );
        const [enr, st, te, cl, sub, ex, att, yrs, facultyDir, evts, routes, feeCats, scholProgs] = await Promise.all([
          targetYearQuery,
          executeQuery('academic', 'SELECT COUNT(*)::int AS total_students FROM students'),
          executeQuery('academic', 'SELECT COUNT(*)::int AS total_teachers FROM teachers'),
          executeQuery('academic', 'SELECT class_name FROM classes ORDER BY class_id'),
          executeQuery('academic', 'SELECT subject_name FROM subjects ORDER BY subject_id'),
          executeQuery('academic', "SELECT exam_name, TO_CHAR(exam_date,'YYYY-MM-DD') AS exam_date, academic_year FROM exams ORDER BY exam_date"),
          executeQuery('attendance', "SELECT TO_CHAR(MIN(attendance_date),'YYYY-MM-DD') AS min_date, TO_CHAR(MAX(attendance_date),'YYYY-MM-DD') AS max_date, COUNT(DISTINCT attendance_date)::int AS school_days FROM attendance_sessions"),
          executeQuery('academic', 'SELECT year_name, status FROM academic_years ORDER BY academic_year_id'),
          executeQuery(
            'academic',
            `SELECT t.teacher_id, t.teacher_name, t.email, t.phone, t.qualification,
                    COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subjects,
                    COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes
             FROM teachers t
             LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id
             LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id
             LEFT JOIN classes c ON ts.class_id = c.class_id
             GROUP BY t.teacher_id, t.teacher_name, t.email, t.phone, t.qualification
             ORDER BY t.teacher_id ASC`
          ),
          executeQuery('academic', "SELECT title, event_type, TO_CHAR(event_date,'YYYY-MM-DD') AS event_date FROM school_events ORDER BY event_date ASC LIMIT 25"),
          executeQuery('academic', 'SELECT route_name, vehicle_number, driver_name FROM transport_routes ORDER BY route_id'),
          executeQuery('finance', 'SELECT category_name FROM fee_categories ORDER BY category_id'),
          executeQuery('finance', 'SELECT program_name FROM scholarship_programs ORDER BY program_id'),
        ]);
        const summary = {
          academic_year: academic_year || yrs.find((y) => y.status === 'Active')?.year_name || '2026-2027',
          enrolled_students: enr[0]?.active_enrollments ?? 0,
          total_students: st[0]?.total_students,
          total_teachers: te[0]?.total_teachers,
          classes: cl.map((c) => c.class_name),
          subjects: sub.map((s) => s.subject_name),
          academic_years: yrs,
          faculty: facultyDir,
          exams: ex,
          attendance: att[0],
          events: evts,
          transport_routes: routes,
          fee_categories: feeCats.map((f) => f.category_name),
          scholarship_programs: scholProgs.map((p) => p.program_name),
        };
        return { databasesUsed: ['academic', 'attendance'], rows: [summary], summary };
      }
      if (module === 'library_overdue' || module === 'library_all') {
        const where = module === 'library_overdue' ? "WHERE li.status = 'Overdue' OR (li.status = 'Issued' AND li.due_date < CURRENT_DATE)" : '';
        const rows = await executeQuery(
          'academic',
          `SELECT s.student_id, s.student_name, c.class_name, lb.title AS book_title,
                  TO_CHAR(li.issue_date,'YYYY-MM-DD') AS issue_date, TO_CHAR(li.due_date,'YYYY-MM-DD') AS due_date, li.status
           FROM library_issues li JOIN library_books lb ON li.book_id = lb.book_id
           JOIN students s ON li.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id
           ${where} ORDER BY li.due_date ASC LIMIT 200`
        );
        return { databasesUsed: ['academic'], rows, summary: { count: rows.length, sample: rows.slice(0, 15) } };
      }
      if (module === 'transport') {
        const rows = await executeQuery(
          'academic',
          `SELECT s.student_id, s.student_name, c.class_name, tr.route_name, tr.vehicle_number, tr.driver_name, st.pickup_stop, tr.monthly_fee
           FROM student_transport st JOIN transport_routes tr ON st.route_id = tr.route_id
           JOIN students s ON st.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id
           ORDER BY tr.route_id ASC LIMIT 300`
        );
        return { databasesUsed: ['academic'], rows, summary: { count: rows.length, sample: rows.slice(0, 15) } };
      }
      if (module === 'events') {
        const rows = await executeQuery('academic', "SELECT event_id, title, event_type, TO_CHAR(event_date,'YYYY-MM-DD') AS event_date, description FROM school_events ORDER BY event_date ASC");
        return { databasesUsed: ['academic'], rows, summary: { count: rows.length, rows } };
      }
      if (module === 'discipline') {
        const rows = await executeQuery(
          'academic',
          `SELECT s.student_id, s.student_name, c.class_name, d.record_type, d.title, TO_CHAR(d.event_date,'YYYY-MM-DD') AS event_date, d.action_taken
           FROM discipline_activities d JOIN students s ON d.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id
           ORDER BY d.event_date DESC LIMIT 200`
        );
        return { databasesUsed: ['academic'], rows, summary: { count: rows.length, sample: rows.slice(0, 15) } };
      }
      const [leaves, names] = await Promise.all([
        executeQuery('attendance', "SELECT leave_id, student_id, teacher_id, applicant_type, TO_CHAR(start_date,'YYYY-MM-DD') AS start_date, TO_CHAR(end_date,'YYYY-MM-DD') AS end_date, reason, status FROM leave_requests ORDER BY start_date DESC LIMIT 200"),
        executeQuery('academic', 'SELECT student_id, student_name FROM students'),
      ]);
      const nMap = new Map(names.map((n) => [Number(n.student_id), n.student_name]));
      const rows = leaves.map((l) => ({ ...l, student_name: l.student_id ? nMap.get(Number(l.student_id)) || null : null }));
      return { databasesUsed: ['academic', 'attendance'], rows, summary: { count: rows.length, sample: rows.slice(0, 15) } };
    },
  },

  // ==================== REPORTING & WORKFLOWS ====================
  {
    name: 'identify_at_risk_students',
    group: 'reporting',
    humanLabel: 'Cross-checking academic, attendance, and support indicators',
    description: 'Workflow A: Identifies students with attendance below threshold AND at least one exam mark below pass_mark (or subject average below pass_mark). Includes pending fees only for admin/accountant.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ count, criteria, rows }',
    inputSchema: z.object({
      attendance_threshold: z.number().min(1).max(100).optional().default(75),
      mark_threshold: z.number().min(1).max(100).optional().default(40),
      use_average: z.boolean().optional().default(false),
      require_outstanding_fees: z.boolean().optional().default(false),
      grade_number: z.string().max(4).optional(),
      subject: z.string().max(60).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        attendance_threshold: { type: Type.NUMBER, description: 'Max attendance % (default 75).' },
        mark_threshold: { type: Type.NUMBER, description: 'Mark cutoff (default 40).' },
        use_average: { type: Type.BOOLEAN, description: 'True to filter by overall exam average % instead of single lowest mark.' },
        require_outstanding_fees: { type: Type.BOOLEAN, description: 'True to require outstanding fee balance > 0.' },
        grade_number: { type: Type.STRING, description: 'Optional grade number like "10".' },
        subject: { type: Type.STRING, description: 'Optional subject name.' },
      },
    },
    async handler({ attendance_threshold = 75, mark_threshold = 40, use_average = false, require_outstanding_fees = false, grade_number, subject }, { userRole }) {
      if (require_outstanding_fees && !canAccessFinance(userRole)) {
        return {
          databasesUsed: [],
          rows: [],
          permissionDenied: true,
          summary: { error: `Permission denied: role "${userRole}" cannot filter by confidential financial fee balances.` },
        };
      }
      const acParams = [mark_threshold];
      let subjJoin = '';
      const acConds = ['m.maximum_marks > 0', 'm.marks_obtained >= 0', 'm.marks_obtained <= m.maximum_marks'];
      if (subject) {
        subjJoin = 'JOIN subjects sub ON m.subject_id = sub.subject_id';
        acParams.push(`%${subject}%`);
        acConds.push(`sub.subject_name ILIKE $${acParams.length}`);
      }
      if (grade_number) {
        acParams.push(`%Grade ${grade_number}%`);
        acConds.push(`c.class_name ILIKE $${acParams.length}`);
      }
      const whereSql = acConds.length ? `WHERE ${acConds.join(' AND ')}` : '';
      const havingSql = (subject || use_average)
        ? 'HAVING AVG((m.marks_obtained::numeric / m.maximum_marks) * 100) < $1'
        : 'HAVING MIN(m.marks_obtained) < $1';

      const [acRows, attRows] = await Promise.all([
        executeQuery(
          'academic',
          `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name,
                  ROUND(AVG(m.marks_obtained)::numeric,2)::float AS average_marks,
                  MIN(m.marks_obtained)::float AS lowest_mark
           FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id
           JOIN marks m ON s.student_id = m.student_id ${subjJoin}
           ${whereSql}
           GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
           ${havingSql}`,
          acParams
        ),
        executeQuery(
          'attendance',
          `SELECT student_id, COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance GROUP BY student_id
           HAVING (SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100 < $1`,
          [attendance_threshold]
        ),
      ]);
      const attMap = new Map(attRows.map((a) => [Number(a.student_id), a]));
      const dbs = ['academic', 'attendance'];
      let feeMap = new Map();
      if (canAccessFinance(userRole)) {
        dbs.push('finance');
        const feeRows = await executeQuery(
          'finance',
          `SELECT student_id, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status
           FROM student_fees WHERE payment_status IN ('Pending','Partial','Overdue') GROUP BY student_id`
        );
        feeMap = new Map(feeRows.map((f) => [Number(f.student_id), f]));
      }
      const rows = acRows
        .filter((s) => attMap.has(Number(s.student_id)) && (!require_outstanding_fees || Number(feeMap.get(Number(s.student_id))?.balance_due || 0) > 0))
        .map((s) => ({
          ...s,
          ...attMap.get(Number(s.student_id)),
          ...(canAccessFinance(userRole) && feeMap.has(Number(s.student_id))
            ? { balance_due: Number(feeMap.get(Number(s.student_id)).balance_due), payment_status: feeMap.get(Number(s.student_id)).payment_status }
            : {}),
        }));
      return {
        databasesUsed: dbs,
        rows: applyRoleMasking(rows, userRole),
        chart: rows.length > 1 ? { type: 'bar', title: 'Students Needing Academic & Attendance Support', xKey: 'student_name', yKeys: ['average_marks', 'attendance_percentage'] } : { type: 'none' },
        reportMeta: { title: 'At-Risk Student Support Report', csvFilename: `at-risk-students-${new Date().toISOString().slice(0, 10)}.csv`, generatedAt: new Date().toISOString() },
        summary: { count: rows.length, attendanceThreshold: attendance_threshold, markThreshold: mark_threshold, requireOutstandingFees: require_outstanding_fees, sample: rows.slice(0, 15) },
      };
    },
  },
  {
    name: 'analyze_attendance_and_exam_trends',
    group: 'reporting',
    humanLabel: 'Analyzing attendance deterioration vs exam trends',
    description: 'Scenario C: Identifies students whose attendance deteriorated between two months (e.g. 2026-11 to 2026-12) and checks whether their exam average also declined between the last two examinations.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ monthA, monthB, deterioratedCount, bothDeclinedCount, rows }',
    inputSchema: z.object({
      month_a: z.string().regex(/^\d{4}-\d{2}$/).optional().default('2026-11'),
      month_b: z.string().regex(/^\d{4}-\d{2}$/).optional().default('2026-12'),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        month_a: { type: Type.STRING, description: 'Earlier month YYYY-MM (default "2026-11").' },
        month_b: { type: Type.STRING, description: 'Later month YYYY-MM (default "2026-12").' },
      },
    },
    async handler({ month_a = '2026-11', month_b = '2026-12' }) {
      const [attRows, exams, students] = await Promise.all([
        executeQuery(
          'attendance',
          `SELECT sa.student_id,
                  TO_CHAR(s.attendance_date, 'YYYY-MM') AS ym,
                  ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS att_pct
           FROM student_attendance sa
           JOIN attendance_sessions s ON sa.session_id = s.session_id
           WHERE TO_CHAR(s.attendance_date, 'YYYY-MM') IN ($1, $2)
           GROUP BY sa.student_id, TO_CHAR(s.attendance_date, 'YYYY-MM')`,
          [month_a, month_b]
        ),
        executeQuery('academic', `SELECT exam_id, exam_name FROM exams ORDER BY exam_date DESC LIMIT 2`),
        executeQuery('academic', `SELECT s.student_id, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id`),
      ]);

      const byStu = new Map();
      for (const r of attRows) {
        const cur = byStu.get(Number(r.student_id)) || {};
        if (r.ym === month_a) cur.att_a = Number(r.att_pct);
        if (r.ym === month_b) cur.att_b = Number(r.att_pct);
        byStu.set(Number(r.student_id), cur);
      }

      const deterioratedIds = [...byStu.entries()]
        .filter(([, v]) => v.att_a !== undefined && v.att_b !== undefined && v.att_b < v.att_a)
        .map(([id]) => id);

      const examDeltaMap = new Map();
      if (exams.length === 2 && deterioratedIds.length) {
        const mkRows = await executeQuery(
          'academic',
          `SELECT student_id, exam_id,
                  ROUND(AVG((marks_obtained::numeric / NULLIF(maximum_marks, 0)) * 100), 2)::float AS avg_pct
           FROM marks
           WHERE exam_id IN ($1, $2) AND student_id = ANY($3::int[]) AND maximum_marks > 0 AND marks_obtained >= 0 AND marks_obtained <= maximum_marks
           GROUP BY student_id, exam_id`,
          [exams[1].exam_id, exams[0].exam_id, deterioratedIds]
        );
        for (const m of mkRows) {
          const cur = examDeltaMap.get(Number(m.student_id)) || {};
          if (Number(m.exam_id) === Number(exams[1].exam_id)) cur.prev_exam = Number(m.avg_pct);
          if (Number(m.exam_id) === Number(exams[0].exam_id)) cur.latest_exam = Number(m.avg_pct);
          examDeltaMap.set(Number(m.student_id), cur);
        }
      }

      const sMap = new Map(students.map((s) => [Number(s.student_id), s]));
      const rows = deterioratedIds
        .map((id) => {
          const st = sMap.get(id) || {};
          const att = byStu.get(id);
          const ex = examDeltaMap.get(id) || {};
          const attDelta = Number((att.att_b - att.att_a).toFixed(2));
          const examDelta = ex.prev_exam !== undefined && ex.latest_exam !== undefined ? Number((ex.latest_exam - ex.prev_exam).toFixed(2)) : null;
          return {
            student_id: id,
            student_name: st.student_name || `Student #${id}`,
            class_name: st.class_name || '',
            section_name: st.section_name || '',
            att_month_a: att.att_a,
            att_month_b: att.att_b,
            attendance_delta: attDelta,
            exam_delta: examDelta,
            both_declined: examDelta !== null && examDelta < 0,
          };
        })
        .sort((a, b) => a.attendance_delta - b.attendance_delta);

      const bothDeclinedCount = rows.filter((r) => r.both_declined).length;
      return {
        databasesUsed: ['academic', 'attendance'],
        rows,
        summary: { month_a, month_b, deterioratedCount: rows.length, bothDeclinedCount, sample: rows.slice(0, 15) },
      };
    },
  },
  {
    name: 'audit_financial_consistency',
    group: 'finance',
    humanLabel: 'Auditing financial balance, transaction, and status consistency',
    description: 'Scenario E: Read-only audit checking fee balances, payment transaction sums, and payment_status label consistency across student_fees and payments.',
    requiredRoles: FINANCE_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ totalChecked, issueCount, rows }',
    inputSchema: z.object({}),
    geminiParameters: { type: Type.OBJECT, properties: {} },
    async handler() {
      const [totals, txRows, statusMismatches, perFeeDrift, eightRows] = await Promise.all([
        executeQuery('finance', 'SELECT COUNT(*) AS fee_count, SUM(total_fee) AS total_billed, SUM(paid_amount) AS total_paid, SUM(total_fee - paid_amount) AS total_outstanding FROM student_fees'),
        executeQuery('finance', 'SELECT COALESCE(SUM(amount_paid), 0) AS tx_total FROM payments'),
        executeQuery(
          'finance',
          `SELECT fee_id, student_id, total_fee, paid_amount, (total_fee - paid_amount) AS balance_due, payment_status,
                  CASE
                    WHEN paid_amount >= total_fee THEN 'Paid'
                    WHEN paid_amount > 0 THEN 'Partial'
                    ELSE 'Pending'
                  END AS expected_finance_js_status
           FROM student_fees
           WHERE (payment_status = 'Pending' AND paid_amount > 0 AND paid_amount < total_fee)
              OR (payment_status = 'Paid' AND paid_amount < total_fee)
              OR (payment_status = 'Partial' AND (paid_amount <= 0 OR paid_amount >= total_fee))
              OR (payment_status = 'Overdue' AND (total_fee - paid_amount) <= 0)
           ORDER BY fee_id ASC LIMIT 100`
        ),
        executeQuery(
          'finance',
          `SELECT sf.fee_id, sf.paid_amount, COALESCE(SUM(p.amount_paid), 0) AS tx_sum
           FROM student_fees sf
           LEFT JOIN payments p ON sf.fee_id = p.fee_id
           GROUP BY sf.fee_id, sf.paid_amount
           HAVING ABS(sf.paid_amount - COALESCE(SUM(p.amount_paid), 0)) > 0.01
           LIMIT 100`
        ),
        executeQuery(
          'finance',
          `SELECT sf.fee_id, sf.total_fee, sf.paid_amount, (sf.total_fee - sf.paid_amount) AS balance_due,
                  sf.payment_status, COALESCE(SUM(p.amount_paid), 0) AS tx_sum
           FROM student_fees sf
           LEFT JOIN payments p ON sf.fee_id = p.fee_id
           WHERE sf.fee_id IN (31, 99, 199, 399, 499, 699, 799, 999)
           GROUP BY sf.fee_id, sf.total_fee, sf.paid_amount, sf.payment_status
           ORDER BY sf.fee_id ASC`
        ),
      ]);
      const t = totals[0] || {};
      const txTotal = Number(txRows[0]?.tx_total || 0);
      const totalPaid = Number(t.total_paid || 0);
      const txDrift = Number((txTotal - totalPaid).toFixed(2));
      return {
        databasesUsed: ['finance'],
        rows: statusMismatches,
        summary: {
          feeCount: Number(t.fee_count || 0),
          totalBilled: Number(t.total_billed || 0),
          totalPaid,
          totalOutstanding: Number(t.total_outstanding || 0),
          transactionTotal: txTotal,
          txDrift,
          perFeeTxDriftCount: perFeeDrift.length,
          statusMismatchCount: statusMismatches.length,
          investigatedEight: eightRows,
        },
      };
    },
  },
  {
    name: 'generate_school_report',
    group: 'reporting',
    humanLabel: 'Preparing your report',
    description: 'Generates a structured downloadable CSV report (attendance, academic, financial, or comprehensive).',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ reportMeta, rows, summary }',
    inputSchema: z.object({
      report_type: z.enum(['attendance', 'academic', 'financial', 'comprehensive']),
      academic_year: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        report_type: { type: Type.STRING, description: 'One of: attendance, academic, financial, comprehensive.' },
        academic_year: { type: Type.STRING, description: 'Optional academic year like "2026-2027".' },
      },
      required: ['report_type'],
    },
    async handler({ report_type, academic_year }, { userRole }) {
      if (report_type === 'financial' && !canAccessFinance(userRole)) {
        throw new Error('Permission denied: your role cannot generate financial reports.');
      }
      const today = new Date().toISOString().slice(0, 10);
      if (report_type === 'attendance') {
        const rows = await getMonthlyAttendanceSummary();
        return {
          databasesUsed: ['attendance'],
          rows,
          chart: { type: 'line', title: 'Monthly Attendance Report', xKey: 'month', yKeys: ['attendance_rate'] },
          reportMeta: { title: 'School Monthly Attendance Report', csvFilename: `attendance-report-${today}.csv`, generatedAt: new Date().toISOString() },
          summary: { reportType: 'attendance', months: rows.length, rows },
        };
      }
      if (report_type === 'financial') {
        const data = await getMonthlyFeeCollection(null);
        return {
          databasesUsed: ['finance'],
          rows: data.monthly || [],
          chart: { type: 'bar', title: 'Monthly Financial Collection Report', xKey: 'month', yKeys: ['collected_amount'] },
          reportMeta: { title: 'School Financial Collection Report', csvFilename: `financial-report-${today}.csv`, generatedAt: new Date().toISOString() },
          summary: data,
        };
      }

      const acParams = academic_year ? [academic_year] : [];
      const classWhere = academic_year ? 'WHERE c.academic_year = $1' : '';
      const examWhere = academic_year ? 'WHERE e.academic_year = $1' : '';

      if (report_type !== 'comprehensive') {
        const examJoinCond = academic_year ? 'LEFT JOIN exams e ON m.exam_id = e.exam_id AND e.academic_year = $1' : '';
        const marksExpr = academic_year
          ? 'ROUND(AVG(CASE WHEN e.exam_id IS NOT NULL AND m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN (m.marks_obtained::numeric / m.maximum_marks) * 100 END)::numeric, 2)::float'
          : 'ROUND(AVG(CASE WHEN m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN (m.marks_obtained::numeric / m.maximum_marks) * 100 END)::numeric, 2)::float';
        const classes = await executeQuery(
          'academic',
          `SELECT c.class_id, c.class_name, c.academic_year, COUNT(DISTINCT s.student_id)::int AS students,
                  ${marksExpr} AS average_marks
           FROM classes c
           LEFT JOIN students s ON c.class_id = s.class_id
           LEFT JOIN marks m ON s.student_id = m.student_id
           ${examJoinCond}
           ${classWhere}
           GROUP BY c.class_id, c.class_name, c.academic_year
           ORDER BY c.class_id`,
          acParams
        );
        return {
          databasesUsed: ['academic'],
          rows: classes,
          chart: { type: 'bar', title: 'Class Academic Performance Report', xKey: 'class_name', yKeys: ['average_marks'] },
          reportMeta: { title: 'Academic Performance Report', csvFilename: `academic-report-${today}.csv`, generatedAt: new Date().toISOString() },
          summary: { academicYearFilter: academic_year || 'all', classes },
        };
      }

      // Comprehensive validated multi-database report (Sections A–G)
      const [
        attOverallRows,
        attBySectionRows,
        holidayRows,
        studentMetaRows,
        gradeAvgRows,
        subjectAvgRows,
        invalidMarksRows,
        examParticipationRows,
        facultyRows,
        facultyAuditRows,
        teacherAttRows,
        finBundle,
      ] = await Promise.all([
        executeQuery(
          'attendance',
          `SELECT COUNT(*)::int AS total_records,
                  SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
                  SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
                  SUM(CASE WHEN sa.status = 'Late' THEN 1 ELSE 0 END)::int AS late_count,
                  SUM(CASE WHEN sa.status = 'Excused' THEN 1 ELSE 0 END)::int AS excused_count,
                  SUM(CASE WHEN sa.status NOT IN ('Present','Absent','Late','Excused') THEN 1 ELSE 0 END)::int AS other_count,
                  COUNT(DISTINCT s.attendance_date)::int AS school_days,
                  TO_CHAR(MIN(s.attendance_date), 'YYYY-MM-DD') AS period_start,
                  TO_CHAR(MAX(s.attendance_date), 'YYYY-MM-DD') AS period_end
           FROM student_attendance sa
           JOIN attendance_sessions s ON sa.session_id = s.session_id`
        ),
        executeQuery(
          'attendance',
          `SELECT sa.student_id,
                  COUNT(*)::int AS total_records,
                  SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
                  SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count
           FROM student_attendance sa
           GROUP BY sa.student_id`
        ),
        executeQuery('academic', `SELECT COUNT(*)::int AS holiday_count FROM school_events WHERE event_type = 'Holiday'`),
        executeQuery(
          'academic',
          `SELECT s.student_id, c.class_id, c.class_name, sec.section_id, sec.section_name
           FROM students s
           JOIN classes c ON s.class_id = c.class_id
           JOIN sections sec ON s.section_id = sec.section_id
           ${classWhere}`,
          acParams
        ),
        executeQuery(
          'academic',
          `SELECT c.class_id, c.class_name,
                  COUNT(DISTINCT s.student_id)::int AS students,
                  COUNT(CASE WHEN m.mark_id IS NOT NULL AND m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN 1 END)::int AS valid_marks_count,
                  ROUND(AVG(CASE WHEN m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks THEN (m.marks_obtained::numeric / m.maximum_marks) * 100 END)::numeric, 2)::float AS average_pct
           FROM classes c
           LEFT JOIN students s ON c.class_id = s.class_id
           LEFT JOIN marks m ON s.student_id = m.student_id
           ${academic_year ? 'LEFT JOIN exams e ON m.exam_id = e.exam_id AND e.academic_year = $1' : ''}
           ${classWhere}
           GROUP BY c.class_id, c.class_name
           ORDER BY c.class_id`,
          acParams
        ),
        executeQuery(
          'academic',
          `SELECT sub.subject_name,
                  COUNT(m.mark_id)::int AS entries,
                  ROUND(AVG((m.marks_obtained::numeric / m.maximum_marks) * 100)::numeric, 2)::float AS average_pct
           FROM marks m
           JOIN subjects sub ON m.subject_id = sub.subject_id
           JOIN exams e ON m.exam_id = e.exam_id
           WHERE m.maximum_marks > 0 AND m.marks_obtained >= 0 AND m.marks_obtained <= m.maximum_marks
             ${academic_year ? 'AND e.academic_year = $1' : ''}
           GROUP BY sub.subject_id, sub.subject_name
           ORDER BY average_pct DESC`,
          acParams
        ),
        executeQuery(
          'academic',
          `SELECT COUNT(*)::int AS invalid_count
           FROM marks m
           ${academic_year ? 'JOIN exams e ON m.exam_id = e.exam_id' : ''}
           WHERE (m.marks_obtained IS NULL OR m.maximum_marks IS NULL OR m.maximum_marks <= 0 OR m.marks_obtained < 0 OR m.marks_obtained > m.maximum_marks)
             ${academic_year ? 'AND e.academic_year = $1' : ''}`,
          acParams
        ),
        executeQuery(
          'academic',
          `SELECT e.exam_id, e.exam_name, TO_CHAR(e.exam_date, 'YYYY-MM-DD') AS exam_date, e.academic_year,
                  COUNT(DISTINCT m.student_id)::int AS participants
           FROM exams e
           LEFT JOIN marks m ON e.exam_id = m.exam_id
           ${examWhere}
           GROUP BY e.exam_id, e.exam_name, e.exam_date, e.academic_year
           ORDER BY e.exam_date ASC`,
          acParams
        ),
        executeQuery(
          'academic',
          `SELECT t.teacher_id, t.teacher_name, t.qualification,
                  COUNT(DISTINCT c.class_id)::int AS grade_count,
                  COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subjects,
                  COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught
           FROM teachers t
           LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id
           LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id
           LEFT JOIN classes c ON ts.class_id = c.class_id
           GROUP BY t.teacher_id, t.teacher_name, t.qualification
           ORDER BY t.teacher_id ASC`
        ),
        executeQuery(
          'academic',
          `SELECT (SELECT COUNT(*)::int FROM teacher_subjects) AS total_assignments,
                  (SELECT COUNT(*)::int FROM (SELECT teacher_id, subject_id, class_id FROM teacher_subjects GROUP BY teacher_id, subject_id, class_id HAVING COUNT(*) > 1) d) AS duplicate_assignments,
                  (SELECT COUNT(*)::int FROM teacher_subjects ts LEFT JOIN teachers t ON ts.teacher_id = t.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id WHERE t.teacher_id IS NULL OR sub.subject_id IS NULL OR c.class_id IS NULL) AS orphan_assignments`
        ),
        executeQuery(
          'attendance',
          `SELECT SUM(sessions_allotted)::int AS total_allotted,
                  SUM(sessions_taken)::int AS total_taken,
                  ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted), 0)) * 100, 2)::float AS completion_pct
           FROM teacher_attendance`
        ),
        canAccessFinance(userRole)
          ? (async () => {
              const finWhere = academic_year ? 'WHERE fs.academic_year = ?' : '';
              const finParams = academic_year ? [academic_year] : [];
              const [totalsRows, txRows, statusRows, misclassifiedRows, eightRows] = await Promise.all([
                executeQuery(
                  'finance',
                  `SELECT COALESCE(SUM(sf.total_fee), 0) AS total_billed,
                          COALESCE(SUM(sf.paid_amount), 0) AS total_paid,
                          COALESCE(SUM(sf.total_fee - sf.paid_amount), 0) AS total_outstanding
                   FROM student_fees sf
                   JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
                   ${finWhere}`,
                  finParams
                ),
                executeQuery(
                  'finance',
                  `SELECT COALESCE(SUM(p.amount_paid), 0) AS tx_total
                   FROM payments p
                   JOIN student_fees sf ON p.fee_id = sf.fee_id
                   JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
                   ${finWhere}`,
                  finParams
                ),
                executeQuery(
                  'finance',
                  `SELECT sf.payment_status,
                          COUNT(*) AS record_count,
                          COALESCE(SUM(sf.total_fee - sf.paid_amount), 0) AS balance_due
                   FROM student_fees sf
                   JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
                   ${finWhere}
                   GROUP BY sf.payment_status`,
                  finParams
                ),
                executeQuery(
                  'finance',
                  `SELECT sf.fee_id, sf.paid_amount, sf.total_fee, sf.payment_status
                   FROM student_fees sf
                   JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
                   WHERE sf.payment_status = 'Pending' AND sf.paid_amount > 0 AND sf.paid_amount < sf.total_fee
                     ${academic_year ? 'AND fs.academic_year = ?' : ''}`,
                  finParams
                ),
                executeQuery(
                  'finance',
                  `SELECT fee_id, total_fee, paid_amount, payment_status
                   FROM student_fees
                   WHERE fee_id IN (31, 99, 199, 399, 499, 699, 799, 999)
                   ORDER BY fee_id`
                ),
              ]);
              return {
                totalBilled: Number(totalsRows[0]?.total_billed || 0),
                totalPaid: Number(totalsRows[0]?.total_paid || 0),
                totalOutstanding: Number(totalsRows[0]?.total_outstanding || 0),
                transactionTotal: Number(txRows[0]?.tx_total || 0),
                statusBreakdown: statusRows.map((r) => ({ ...r, record_count: Number(r.record_count), balance_due: Number(r.balance_due) })),
                misclassifiedPending: misclassifiedRows,
                investigatedEight: eightRows,
              };
            })()
          : Promise.resolve(null),
      ]);

      // Build section-level & grade-level attendance from actual recorded rows
      const stuMap = new Map(studentMetaRows.map((s) => [Number(s.student_id), s]));
      const secMap = new Map();
      const gradeAttMap = new Map();
      for (const r of attBySectionRows) {
        const meta = stuMap.get(Number(r.student_id));
        if (!meta) continue;
        const secKey = `${meta.class_id}::${meta.section_id}`;
        const secEntry = secMap.get(secKey) || { class_id: meta.class_id, class_name: meta.class_name, section_name: meta.section_name, total_records: 0, present_count: 0, absent_count: 0 };
        secEntry.total_records += Number(r.total_records);
        secEntry.present_count += Number(r.present_count);
        secEntry.absent_count += Number(r.absent_count);
        secMap.set(secKey, secEntry);

        const gEntry = gradeAttMap.get(meta.class_id) || { class_id: meta.class_id, class_name: meta.class_name, total_records: 0, present_count: 0, absent_count: 0 };
        gEntry.total_records += Number(r.total_records);
        gEntry.present_count += Number(r.present_count);
        gEntry.absent_count += Number(r.absent_count);
        gradeAttMap.set(meta.class_id, gEntry);
      }

      const topAbsentSections = [...secMap.values()]
        .map((s) => ({ ...s, attendance_pct: s.total_records ? Number(((s.present_count / s.total_records) * 100).toFixed(2)) : 0 }))
        .sort((a, b) => b.absent_count - a.absent_count || a.attendance_pct - b.attendance_pct)
        .slice(0, 5);

      const att0 = attOverallRows[0] || {};
      const attTotal = Number(att0.total_records || 0);
      const attPresent = Number(att0.present_count || 0);
      const totalStudents = studentMetaRows.length;
      const validMarksCount = gradeAvgRows.reduce((s, g) => s + Number(g.valid_marks_count || 0), 0);

      const crossDomain = gradeAvgRows.map((g) => {
        const ga = gradeAttMap.get(g.class_id);
        return {
          class_name: g.class_name,
          students: g.students,
          attendance_pct: ga && ga.total_records ? Number(((ga.present_count / ga.total_records) * 100).toFixed(2)) : null,
          average_pct: g.average_pct,
        };
      });

      const payload = {
        academicYear: academic_year || null,
        attendance: {
          hasAcademicYearColumn: false,
          totalRecords: attTotal,
          presentCount: attPresent,
          absentCount: Number(att0.absent_count || 0),
          lateCount: Number(att0.late_count || 0),
          excusedCount: Number(att0.excused_count || 0),
          otherCount: Number(att0.other_count || 0),
          overallAttendancePct: attTotal ? Number(((attPresent / attTotal) * 100).toFixed(2)) : 0,
          schoolDays: Number(att0.school_days || 0),
          periodStart: att0.period_start || null,
          periodEnd: att0.period_end || null,
          holidayCount: Number(holidayRows[0]?.holiday_count || 0),
          topAbsentSections,
        },
        finance: finBundle,
        academic: {
          totalStudents,
          validMarksCount,
          excludedInvalidMarksCount: Number(invalidMarksRows[0]?.invalid_count || 0),
          gradeAverages: gradeAvgRows,
          subjectAverages: subjectAvgRows,
          exams: examParticipationRows.map((e) => ({
            ...e,
            participation_pct: totalStudents ? Number(((Number(e.participants) / totalStudents) * 100).toFixed(2)) : 0,
          })),
        },
        faculty: {
          uniqueFacultyCount: facultyRows.length,
          totalAssignmentCount: Number(facultyAuditRows[0]?.total_assignments || 0),
          duplicateAssignmentsCount: Number(facultyAuditRows[0]?.duplicate_assignments || 0),
          orphanAssignmentsCount: Number(facultyAuditRows[0]?.orphan_assignments || 0),
          multiGradeCount: facultyRows.filter((f) => Number(f.grade_count || 0) > 1).length,
          missingSubjectMappings: facultyRows.filter((f) => !f.subjects),
          totalAllottedSessions: Number(teacherAttRows[0]?.total_allotted || 0),
          totalTakenSessions: Number(teacherAttRows[0]?.total_taken || 0),
          completionPct: teacherAttRows[0]?.completion_pct ?? null,
          members: facultyRows,
        },
        crossDomain,
      };

      const validation = validateComprehensiveReportData(payload);
      const formattedReport = formatValidatedComprehensiveReport(payload, validation);

      if (!validation.passed) {
        return {
          databasesUsed: ['academic', 'attendance', ...(finBundle ? ['finance'] : [])],
          rows: [],
          reportMeta: null,
          summary: { validationBlocked: true, validation, formattedReport },
        };
      }

      return {
        databasesUsed: ['academic', 'attendance', ...(finBundle ? ['finance'] : [])],
        rows: crossDomain,
        chart: { type: 'bar', title: 'Grade-wise Attendance vs Exam Average (%)', xKey: 'class_name', yKeys: ['attendance_pct', 'average_pct'] },
        reportMeta: { title: 'Validated Comprehensive School Report', csvFilename: `comprehensive-report-${today}.csv`, generatedAt: new Date().toISOString() },
        summary: { ...payload, validation, formattedReport },
      };
    },
  },

  // ==================== CONTROLLED DRAFT ACTIONS (PHASE 9) ====================
  {
    name: 'draft_fee_reminders',
    group: 'actions',
    humanLabel: 'Preparing draft fee reminders for review',
    description: 'Drafts fee reminder notifications for students with Overdue/Pending balances. READ-ONLY: never sends messages or modifies database records; returns a preview awaiting explicit user confirmation.',
    requiredRoles: FINANCE_ROLES,
    mutatesDatabase: false,
    requiresConfirmation: true,
    outputSchema: '{ status: awaiting_confirmation, actionProposal, rows }',
    inputSchema: z.object({
      min_balance: z.number().min(0).optional().default(100),
      limit: z.number().int().min(1).max(20).optional().default(10),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        min_balance: { type: Type.NUMBER, description: 'Minimum pending balance (default 100).' },
        limit: { type: Type.INTEGER, description: 'Max recipients to preview (default 10).' },
      },
    },
    async handler({ min_balance = 100, limit = 10 }, { userEmail, userRole }) {
      const [students, feeRows] = await Promise.all([
        executeQuery('academic', 'SELECT s.student_id, s.admission_number, s.student_name, s.parent_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id'),
        executeQuery(
          'finance',
          `SELECT student_id, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status
           FROM student_fees WHERE payment_status IN ('Overdue','Pending','Partial')
           GROUP BY student_id HAVING balance_due >= ? ORDER BY balance_due DESC LIMIT ?`,
          [min_balance, limit]
        ),
      ]);
      const sMap = new Map(students.map((s) => [Number(s.student_id), s]));
      const recipients = feeRows.map((f) => {
        const s = sMap.get(Number(f.student_id)) || {};
        return {
          student_id: f.student_id,
          student_name: s.student_name || `Student #${f.student_id}`,
          parent_name: s.parent_name || 'Parent/Guardian',
          class_name: s.class_name || '',
          balance_due: Number(f.balance_due),
          payment_status: f.payment_status,
          draft_message: `Dear ${s.parent_name || 'Parent/Guardian'}, a balance of ${fmtMoney(f.balance_due)} (${f.payment_status}) is currently pending for ${s.student_name || 'your ward'}. Please settle at your earliest convenience.`,
        };
      });
      const proposalId = `act-fee-${Date.now()}`;
      await recordAuditEvent({ userEmail, role: userRole, question: `Proposed draft_fee_reminders (${recipients.length} recipients)`, databasesUsed: ['academic', 'finance'], rowCount: recipients.length, status: 'draft_proposed' });
      return {
        databasesUsed: ['academic', 'finance'],
        rows: recipients,
        actionProposal: {
          proposalId,
          actionType: 'fee_reminders',
          title: `Draft Fee Reminders (${recipients.length} recipients)`,
          description: 'No messages have been sent and no database records were changed. Review the preview below and confirm explicitly if you want this draft logged as approved.',
          recipientCount: recipients.length,
          status: 'awaiting_confirmation',
          requiresConfirmation: true,
          preview: recipients.slice(0, 5).map((r) => ({ recipient: `${r.parent_name} (${r.student_name})`, message: r.draft_message })),
        },
        summary: { status: 'awaiting_confirmation', recipientCount: recipients.length, totalPending: recipients.reduce((s, r) => s + r.balance_due, 0) },
      };
    },
  },
  {
    name: 'draft_attendance_alerts',
    group: 'actions',
    humanLabel: 'Preparing draft attendance alerts for review',
    description: 'Drafts parent attendance alerts for students below an attendance threshold (default 75%). READ-ONLY: never sends messages or modifies database records; returns a preview awaiting explicit user confirmation.',
    requiredRoles: ALERT_ROLES,
    mutatesDatabase: false,
    requiresConfirmation: true,
    outputSchema: '{ status: awaiting_confirmation, actionProposal, rows }',
    inputSchema: z.object({
      threshold: z.number().min(1).max(100).optional().default(75),
      limit: z.number().int().min(1).max(20).optional().default(10),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        threshold: { type: Type.NUMBER, description: 'Attendance % threshold (default 75).' },
        limit: { type: Type.INTEGER, description: 'Max recipients to preview (default 10).' },
      },
    },
    async handler({ threshold = 75, limit = 10 }, { userEmail, userRole }) {
      const [students, attRows] = await Promise.all([
        executeQuery('academic', 'SELECT s.student_id, s.student_name, s.parent_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id'),
        executeQuery(
          'attendance',
          `SELECT student_id, COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance GROUP BY student_id
           HAVING (SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100 < $1
           ORDER BY attendance_percentage ASC LIMIT $2`,
          [threshold, limit]
        ),
      ]);
      const sMap = new Map(students.map((s) => [Number(s.student_id), s]));
      const recipients = attRows.map((a) => {
        const s = sMap.get(Number(a.student_id)) || {};
        return {
          student_id: a.student_id,
          student_name: s.student_name || `Student #${a.student_id}`,
          parent_name: s.parent_name || 'Parent/Guardian',
          class_name: s.class_name || '',
          attendance_percentage: a.attendance_percentage,
          draft_message: `Dear ${s.parent_name || 'Parent/Guardian'}, ${s.student_name || 'your ward'} currently has ${a.attendance_percentage}% recorded attendance (${a.present_sessions}/${a.total_sessions} sessions). Please connect with the school if any support is needed.`,
        };
      });
      const proposalId = `act-att-${Date.now()}`;
      await recordAuditEvent({ userEmail, role: userRole, question: `Proposed draft_attendance_alerts (${recipients.length} recipients)`, databasesUsed: ['academic', 'attendance'], rowCount: recipients.length, status: 'draft_proposed' });
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: recipients,
        actionProposal: {
          proposalId,
          actionType: 'attendance_alerts',
          title: `Draft Attendance Alerts (${recipients.length} recipients)`,
          description: 'No notifications have been sent and no database records were changed. Review the preview below and confirm explicitly if you want this draft logged as approved.',
          recipientCount: recipients.length,
          status: 'awaiting_confirmation',
          requiresConfirmation: true,
          preview: recipients.slice(0, 5).map((r) => ({ recipient: `${r.parent_name} (${r.student_name})`, message: r.draft_message })),
        },
        summary: { status: 'awaiting_confirmation', recipientCount: recipients.length, threshold },
      };
    },
  },
  // ==================== GROUP FOLLOW-UP METRICS ====================
  {
    name: 'get_group_student_metrics',
    group: 'student',
    humanLabel: 'Calculating metrics for the selected students',
    description: 'Computes overall attendance %, exam marks, or fee balances for a specific list of student_ids (e.g., from a previous turn like "attendance percentage of those students").',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ metric, count, rows }',
    inputSchema: z.object({
      student_ids: z.array(z.number().int().positive()).min(1).max(500),
      metric: z.enum(['attendance', 'marks', 'fees', 'profile']).default('attendance'),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        student_ids: {
          type: Type.ARRAY,
          items: { type: Type.INTEGER },
          description: 'Array of student_id values from the previous result.',
        },
        metric: {
          type: Type.STRING,
          description: '"attendance", "marks", "fees", or "profile".',
        },
      },
      required: ['student_ids', 'metric'],
    },
    async handler({ student_ids, metric }, { userRole }) {
      if (metric === 'fees' && !canAccessFinance(userRole)) {
        return {
          databasesUsed: [],
          rows: [],
          permissionDenied: true,
          summary: { error: `Permission denied: role "${userRole}" cannot access financial records.` },
        };
      }
      const students = await executeQuery(
        'academic',
        `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
         FROM students s
         JOIN classes c ON s.class_id = c.class_id
         JOIN sections sec ON s.section_id = sec.section_id
         WHERE s.student_id = ANY($1::int[])
         ORDER BY s.student_id ASC`,
        [student_ids]
      );
      if (metric === 'profile') {
        return {
          databasesUsed: ['academic'],
          rows: students,
          summary: { metric: 'profile', count: students.length, sample: students.slice(0, 20) },
        };
      }
      const sMap = new Map(students.map((s) => [Number(s.student_id), s]));

      if (metric === 'attendance') {
        const attRows = await executeQuery(
          'attendance',
          `SELECT student_id,
                  COUNT(*)::int AS total_sessions,
                  SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                  SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                  ROUND((SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0))*100,2)::float AS attendance_percentage
           FROM student_attendance
           WHERE student_id = ANY($1::int[])
           GROUP BY student_id
           ORDER BY attendance_percentage ASC`,
          [student_ids]
        );
        const rows = attRows.map((a) => ({ ...sMap.get(Number(a.student_id)), ...a }));
        const avgPct = rows.length ? Number((rows.reduce((s, r) => s + Number(r.attendance_percentage || 0), 0) / rows.length).toFixed(2)) : 0;
        return {
          databasesUsed: ['academic', 'attendance'],
          rows,
          chart: rows.length > 1 ? { type: 'bar', title: 'Attendance % for Selected Students', xKey: 'student_name', yKeys: ['attendance_percentage'] } : { type: 'none' },
          summary: { metric: 'attendance', count: rows.length, groupAveragePct: avgPct, sample: rows.slice(0, 20) },
        };
      }

      if (metric === 'marks') {
        const mkRows = await executeQuery(
          'academic',
          `SELECT student_id,
                  ROUND(AVG(marks_obtained)::numeric, 2)::float AS average_marks,
                  SUM(marks_obtained)::float AS total_marks,
                  SUM(maximum_marks)::float AS max_total
           FROM marks
           WHERE student_id = ANY($1::int[])
           GROUP BY student_id
           ORDER BY average_marks DESC`,
          [student_ids]
        );
        const rows = mkRows.map((m) => ({ ...sMap.get(Number(m.student_id)), ...m }));
        return {
          databasesUsed: ['academic'],
          rows,
          chart: rows.length > 1 ? { type: 'bar', title: 'Average Marks for Selected Students', xKey: 'student_name', yKeys: ['average_marks'] } : { type: 'none' },
          summary: { metric: 'marks', count: rows.length, sample: rows.slice(0, 20) },
        };
      }

      const placeholders = student_ids.map(() => '?').join(',');
      const feeRows = await executeQuery(
        'finance',
        `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount,
                SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status
         FROM student_fees
         WHERE student_id IN (${placeholders})
         GROUP BY student_id
         ORDER BY balance_due DESC`,
        student_ids
      );
      const rows = feeRows.map((f) => ({ ...sMap.get(Number(f.student_id)), total_fee: Number(f.total_fee), paid_amount: Number(f.paid_amount), balance_due: Number(f.balance_due), payment_status: f.payment_status }));
      return {
        databasesUsed: ['academic', 'finance'],
        rows,
        summary: { metric: 'fees', count: rows.length, totalDue: rows.reduce((s, r) => s + r.balance_due, 0), sample: rows.slice(0, 20) },
      };
    },
  },

  // ==================== GUARDED AD-HOC ANALYTICS (LAST RESORT) ====================
  {
    name: 'get_database_schema_catalog',
    group: 'reporting',
    humanLabel: 'Checking available data fields',
    description: 'Returns exact table names, column names, join keys, and case-sensitive enum values for the authorized databases. Call only before run_guarded_analytics_query when a custom question is not covered by any typed domain tool.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ catalog }',
    inputSchema: z.object({}),
    geminiParameters: { type: Type.OBJECT, properties: {} },
    async handler(_args, { userRole }) {
      const allowedDbs = canAccessFinance(userRole) ? ['academic', 'attendance', 'finance'] : ['academic', 'attendance'];
      const catalog = {};
      for (const dbKey of allowedDbs) {
        catalog[dbKey] = {
          dialect: DATABASE_SCHEMAS[dbKey].dialect,
          tables: Object.fromEntries(
            Object.entries(DATABASE_SCHEMAS[dbKey].tables).map(([tbl, def]) => [tbl, { columns: def.columns, allowedValues: def.allowedValues || null }])
          ),
        };
      }
      return { databasesUsed: [], rows: [], summary: { catalog } };
    },
  },
  {
    name: 'run_guarded_analytics_query',
    group: 'reporting',
    humanLabel: 'Running custom read-only analytics check',
    description: 'LAST RESORT ONLY: use ONLY when none of the typed domain tools can answer a custom ad-hoc question (e.g., payments grouped by method, discounts by reason, custom cross-table filters, consecutive streaks, gender breakdowns). Strictly validated read-only single SELECT/WITH query; RBAC-enforced; max 1000 rows; raw SQL is never shown to end users.',
    requiredRoles: ALL_ROLES,
    mutatesDatabase: false,
    outputSchema: '{ db, rowCount, rows }',
    inputSchema: z.object({
      db: z.enum(['academic', 'attendance', 'finance']),
      purpose: z.string().min(3).max(160),
      sql: z.string().min(8).max(3000),
    }),
    geminiParameters: {
      type: Type.OBJECT,
      properties: {
        db: { type: Type.STRING, description: 'Target DB: "academic" (PostgreSQL), "attendance" (PostgreSQL), or "finance" (MySQL).' },
        purpose: { type: Type.STRING, description: 'Plain-English purpose of the check (never include SQL).' },
        sql: { type: Type.STRING, description: 'Single read-only SELECT or WITH query using exact schema table/column names. No semicolons or comments.' },
      },
      required: ['db', 'purpose', 'sql'],
    },
    async handler({ db, sql }, { userRole }) {
      if (db === 'finance' && !canAccessFinance(userRole)) {
        return {
          databasesUsed: [],
          rows: [],
          permissionDenied: true,
          summary: { error: `Permission denied: role "${userRole}" cannot access financial records.` },
        };
      }
      const check = validateSql(db, sql, { defaultLimit: 1000 });
      if (!check.valid) {
        return {
          databasesUsed: [],
          rows: [],
          summary: { validationError: check.error },
        };
      }
      const rows = await executeQuery(db, check.sql);
      const masked = applyRoleMasking(rows, userRole);
      return {
        databasesUsed: [db],
        rows: masked,
        summary: {
          db,
          rowCount: masked.length,
          truncatedSample: masked.length > 35,
          rows: masked.slice(0, 35),
        },
      };
    },
  },
];

export const TOOL_MAP = new Map(TOOL_DEFINITIONS.map((t) => [t.name, t]));

export function listToolsForRole(role = 'admin') {
  return TOOL_DEFINITIONS.filter((t) => t.requiredRoles.includes(role)).map((t) => ({
    name: t.name,
    group: t.group,
    description: t.description,
    outputSchema: t.outputSchema,
    requiredRoles: t.requiredRoles,
    mutatesDatabase: t.mutatesDatabase,
    requiresConfirmation: Boolean(t.requiresConfirmation),
  }));
}

export function getGeminiFunctionDeclarations(role = 'admin') {
  // Always expose full metadata so Gemini can politely explain forbidden finance tools rather than hallucinating
  return TOOL_DEFINITIONS.map((t) => ({
    name: t.name,
    description: t.requiredRoles.includes(role)
      ? t.description
      : `[RESTRICTED FOR ${role.toUpperCase()}] ${t.description}`,
    parameters: t.geminiParameters,
  }));
}

/**
 * Strictly validates RBAC permissions and Zod input schema before executing any tool.
 */
export async function executeRegisteredTool(toolName, rawArgs = {}, context = {}) {
  const startedAt = Date.now();
  const userRole = context?.userRole;
  const userEmail = context?.userEmail || 'system';
  if (!userRole || !ALL_ROLES.includes(userRole)) {
    recordAuditEvent({ userEmail, role: userRole || 'anonymous', question: `tool:${toolName}`, status: 'forbidden_unauthenticated', blockedReason: 'Missing or invalid userRole', durationMs: Date.now() - startedAt }).catch(() => {});
    return {
      ok: false,
      permissionDenied: true,
      tool: toolName,
      humanLabel: 'Authentication check',
      error: 'Authentication required: valid userRole is missing.',
      durationMs: Date.now() - startedAt,
    };
  }

  const tool = TOOL_MAP.get(toolName);
  if (!tool) {
    return { ok: false, tool: toolName, humanLabel: 'Unknown operation', error: `Unknown tool: ${toolName}`, durationMs: Date.now() - startedAt };
  }

  if (!tool.requiredRoles.includes(userRole)) {
    const errMsg = `Permission denied: role "${userRole}" is not authorized to use ${tool.name}.`;
    recordAuditEvent({ userEmail, role: userRole, question: `tool:${tool.name}`, status: 'forbidden_rbac', blockedReason: errMsg, durationMs: Date.now() - startedAt }).catch(() => {});
    return {
      ok: false,
      permissionDenied: true,
      tool: tool.name,
      group: tool.group,
      humanLabel: tool.humanLabel,
      error: errMsg,
      durationMs: Date.now() - startedAt,
    };
  }

  const parsed = tool.inputSchema.safeParse(rawArgs || {});
  if (!parsed.success) {
    return {
      ok: false,
      tool: tool.name,
      group: tool.group,
      humanLabel: tool.humanLabel,
      error: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'arg'}: ${i.message}`).join('; ')}`,
      durationMs: Date.now() - startedAt,
    };
  }

  try {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Tool "${tool.name}" timed out after 15000ms.`)), 15_000);
    });
    const out = await Promise.race([tool.handler(parsed.data, context), timeoutPromise]).finally(() => clearTimeout(timer));
    if (out.permissionDenied) {
      recordAuditEvent({ userEmail, role: userRole, question: `tool:${tool.name}`, status: 'forbidden_rbac', blockedReason: out.summary?.error || 'Permission denied', durationMs: Date.now() - startedAt }).catch(() => {});
      return {
        ok: false,
        permissionDenied: true,
        tool: tool.name,
        group: tool.group,
        humanLabel: tool.humanLabel,
        error: out.summary?.error || `Permission denied for ${tool.name}.`,
        durationMs: Date.now() - startedAt,
      };
    }
    if (out.summary?.validationError) {
      recordAuditEvent({ userEmail, role: userRole, question: `tool:${tool.name}`, status: 'validation_rejected', blockedReason: out.summary.validationError, durationMs: Date.now() - startedAt }).catch(() => {});
      return {
        ok: false,
        tool: tool.name,
        group: tool.group,
        humanLabel: tool.humanLabel,
        error: `Query validation rejected: ${out.summary.validationError}`,
        durationMs: Date.now() - startedAt,
      };
    }
    recordAuditEvent({ userEmail, role: userRole, question: `tool:${tool.name}`, databasesUsed: out.databasesUsed || [], rowCount: (out.rows || []).length, durationMs: Date.now() - startedAt, status: 'tool_ok' }).catch(() => {});
    return {
      ok: true,
      tool: tool.name,
      group: tool.group,
      humanLabel: tool.humanLabel,
      databasesUsed: out.databasesUsed || [],
      rows: out.rows || [],
      chart: out.chart || { type: 'none' },
      reportMeta: out.reportMeta || null,
      actionProposal: out.actionProposal || null,
      memoryPatch: out.memoryPatch || null,
      summary: out.summary || {},
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      tool: tool.name,
      group: tool.group,
      humanLabel: tool.humanLabel,
      error: err.message || 'Tool execution failed.',
      durationMs: Date.now() - startedAt,
    };
  }
}
