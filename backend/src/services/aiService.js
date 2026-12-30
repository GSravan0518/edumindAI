import OpenAI from 'openai';
import { z } from 'zod';
import { env } from '../config/env.js';
import { executeQuery, isDemoMode } from '../config/databases.js';
import { getSchemaPromptText } from './schemaRegistry.js';
import { executeQueryPlan } from './queryOrchestrator.js';
import { answerWithLocalEngine, hasMatchingRecordInDatabase } from './localChatEngine.js';
import { getCachedQueryResult, setCachedQueryResult, recordQueryTrace } from './queryCache.js';
import { isGeminiConfigured, generateStructuredPlanWithGemini, classifySchoolDomainWithGemini } from './geminiProvider.js';
import { orchestrateAgentRequest } from './agentOrchestrator.js';
import { runLangGraphAgent } from './langgraphOrchestrator.js';
import { checkEnglishOnly, checkPromptInjection, applyRoleMasking } from './securityGuard.js';
import { recordAuditEvent } from './auditService.js';
import { detectIntent, MONTHS, extractIsoDate } from './intentDetector.js';
import { generateAssistantResponse } from './responseGenerator.js';
import { getRankedStudents, compareLastTwoExams, compareTwoStudents } from './studentIntelligenceService.js';
import { getDailyAttendanceSummary, getStudentsByAttendanceStatus, getStudentAttendanceExtremes, getAttendanceExtremesByDimension, getClassOrTeacherSchedule } from './attendanceIntelligenceService.js';
import { canAccessFinance, getMonthlyFeeCollection } from './financeIntelligenceService.js';
import { getConversationContext, updateConversationContext } from './contextManager.js';

const queryPlanSchema = z.object({
  outOfScope: z.boolean().optional().default(false),
  databasesUsed: z.array(z.enum(['academic', 'finance', 'attendance'])).optional().default([]),
  joinKey: z.enum(['student_id', 'teacher_id', 'class_id']).nullable().optional().default(null),
  joinType: z.enum(['inner', 'left']).optional().default('inner'),
  queries: z
    .array(
      z.object({
        db: z.enum(['academic', 'finance', 'attendance']),
        purpose: z.string().optional().default(''),
        sql: z.string().min(6),
      })
    )
    .max(5)
    .optional()
    .default([]),
  chartSuggestion: z
    .object({
      type: z.enum(['bar', 'line', 'pie', 'none']).optional().default('none'),
      title: z.string().optional(),
      xKey: z.string().optional(),
      yKeys: z.array(z.string()).optional(),
    })
    .optional()
    .default({ type: 'none' }),
});

const FINANCE_ONLY_INTENTS = new Set([
  'teacher_salary',
  'student_fees',
  'faculty_salary',
  'student_fees_summary',
  'monthly_fee_collection',
  'scholarship_lookup',
]);

const FINANCE_FORBIDDEN_MESSAGE =
  "You don't have permission to access confidential financial records with your current role. Please contact an administrator or accountant.";

function validateAiPlan(raw) {
  const parsed = queryPlanSchema.safeParse(raw);
  if (!parsed.success) {
    return { valid: false, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  return { valid: true, plan: parsed.data };
}

function formatMoney(v) {
  const n = Number(v);
  return Number.isFinite(n) ? `$${n.toLocaleString('en-US')}` : String(v);
}

function extractContextPatch(intent, rows = []) {
  const e = intent.entities || {};
  const patch = { lastIntent: intent.intent };
  if (e.gradeNumber) patch.lastGradeNumber = e.gradeNumber;
  if (e.subject) patch.lastSubject = e.subject;
  if (e.date) patch.lastDate = e.date;
  if (e.student) {
    patch.lastEntity = { type: 'student', record: e.student };
    patch.lastNotFoundName = null;
  } else if (e.teacher) {
    patch.lastEntity = { type: 'teacher', record: e.teacher };
    patch.lastNotFoundName = null;
  } else if (rows.length === 1 && rows[0]?.student_id && rows[0]?.student_name) {
    patch.lastEntity = {
      type: 'student',
      record: {
        student_id: rows[0].student_id,
        admission_number: rows[0].admission_number || '',
        student_name: rows[0].student_name,
      },
    };
    patch.lastNotFoundName = null;
  } else if (rows.length === 1 && rows[0]?.teacher_id && rows[0]?.teacher_name) {
    patch.lastEntity = {
      type: 'teacher',
      record: {
        teacher_id: rows[0].teacher_id,
        teacher_name: rows[0].teacher_name,
      },
    };
    patch.lastNotFoundName = null;
  }
  return patch;
}

const hasRealOpenAiKey =
  Boolean(env.OPENAI_API_KEY) && !env.OPENAI_API_KEY.includes('your-openai-api-key');
const activeApiKey = hasRealOpenAiKey
  ? env.OPENAI_API_KEY
  : env.GEMINI_API_KEY || env.GROQ_API_KEY || '';
const activeBaseUrl = env.AI_BASE_URL
  ? env.AI_BASE_URL
  : !hasRealOpenAiKey && env.GEMINI_API_KEY
    ? 'https://generativelanguage.googleapis.com/v1beta/openai'
    : !hasRealOpenAiKey && env.GROQ_API_KEY
      ? 'https://api.groq.com/openai/v1'
      : undefined;
const activeModel =
  !hasRealOpenAiKey && env.GEMINI_API_KEY && env.OPENAI_MODEL === 'gpt-4o-mini'
    ? 'gemini-3.5-flash-lite'
    : !hasRealOpenAiKey && env.GROQ_API_KEY && env.OPENAI_MODEL === 'gpt-4o-mini'
      ? 'llama-3.3-70b-versatile'
      : env.OPENAI_MODEL;

const openaiClient = activeApiKey
  ? new OpenAI({ apiKey: activeApiKey, ...(activeBaseUrl ? { baseURL: activeBaseUrl } : {}) })
  : null;

const GREETING_START_RE = /^(hi+|hello+|good\s+(morning|afternoon|evening|day)|greetings|thanks?|thank\s+you|you'?re\s+welcome|okay|bye|goodbye|nice\s+to\s+meet\s+you|have\s+a\s+(nice|great|good|wonderful)\s+(day|evening))\b/i;
const WISHES_RE = /\b(have\s+a\s+(nice|great|good|wonderful)\s+(day|evening)|you'?re\s+welcome)\b/i;
const SMALLTALK_RE = /\b(how\s+are\s+you(\s+doing)?|how\s+do\s+you\s+do|nice\s+to\s+meet\s+you|you\s+are\s+(very\s+)?helpful|that'?s\s+helpful)\b/i;
const CAPABILITY_RE = /\b(what\s+can\s+you\s+do|what\s+can\s+you\s+help|how\s+can\s+you\s+help|what\s+do\s+you\s+do|who\s+are\s+you|your\s+capabilities|explain\s+your\s+purpose|what\s+is\s+your\s+purpose|help\s+me)\b/i;
const INTERESTING_RE = /\b(tell\s+me\s+something\s+interesting|fun\s+fact|say\s+something\s+interesting)\b/i;
const STRICT_OUT_OF_DOMAIN_MESSAGE =
  "I'm EduMind AI, designed to assist with school-related information and administration. I can help you with students, attendance, academics, faculty and fees.";
const OUT_OF_SCOPE_MESSAGE = STRICT_OUT_OF_DOMAIN_MESSAGE;

const MONTH_NAMES_FULL = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DB_KEYWORDS = [
  'student', 'students', 'pupil', 'kid', 'kids', 'children', 'learner', 'learners', 'batch', 'cohort', 'admission', 'admitted', 'joined', 'joining', 'join', 'enroll', 'enrolled', 'enrollment', 'enrollments', 'strength', 'headcount', 'academic', 'year', 'promotion', 'promoted', 'timetable', 'schedule', 'parent', 'guardian', 'contact', 'phone', 'mobile', 'email', 'dob', 'birth',
  'teacher', 'teachers', 'faculty', 'staff', 'prof', 'professor', 'instructor', 'instructors', 'educator', 'educators', 'teach', 'teaches', 'taught', 'qualification', 'homeroom', 'deal', 'deals', 'handle', 'handles',
  'class', 'classes', 'classroom', 'classrooms', 'grade', 'section', 'sections', 'male', 'female', 'boy', 'boys', 'girl', 'girls', 'term', 'semester',
  'subject', 'subjects', 'math', 'mathematics', 'science', 'english', 'history', 'computer', 'physics', 'chemistry', 'biology', 'economics',
  'exam', 'exams', 'mark', 'marks', 'score', 'scores', 'scored', 'average', 'top', 'topper', 'toppers', 'first', '1st', 'rank', 'ranking', 'ranks', 'stood', 'lowest', 'highest', 'best', 'worst', 'gpa', 'pass', 'passed', 'fail', 'failed', 'failing', 'performance', 'declining', 'improving', 'compare', 'comparison', 'percentage',
  'fee', 'fees', 'payment', 'payments', 'paid', 'pending', 'overdue', 'unpaid', 'due', 'dues', 'owes', 'owe', 'balance', 'bill', 'bills', 'cleared', 'defaulter', 'defaulters', 'discount', 'discounts', 'tuition', 'revenue', 'collection', 'billed', 'refund', 'monthly', 'annual',
  'salary', 'salaries', 'payroll', 'allotted', 'alloted', 'taken', 'workload', 'package', 'compensation', 'earn',
  'attendance', 'absent', 'absentee', 'absentees', 'abesent', 'present', 'late', 'excused', 'session', 'sessions', 'leave', 'leaves', 'regularly', 'irregular', 'coming', 'skipping',
  'assignment', 'assignments', 'submission', 'submissions', 'homework', 'unsubmitted', 'missing',
  'library', 'book', 'books', 'borrowed', 'issued', 'returned', 'author',
  'transport', 'bus', 'buses', 'route', 'routes', 'driver', 'pickup', 'vehicle',
  'scholarship', 'scholarships', 'eligible', 'award', 'awards',
  'discipline', 'disciplinary', 'sports', 'competition', 'achievement', 'achievements',
  'event', 'events', 'holiday', 'holidays', 'break', 'vacation', 'closed', 'ptm', 'calendar', 'announcement', 'announcements',
  'risk', 'critical', 'alert', 'alerts', 'remind', 'reminder', 'reminders', 'draft', 'notification', 'notifications', 'database', 'databases', 'school', 'report',
];

function hasDbKeywordInText(text) {
  const q = String(text || '').toLowerCase();
  return DB_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(q));
}

function getConversationalReply(question) {
  const q = question.trim().toLowerCase();
  const hasDbKeyword = hasDbKeywordInText(q);
  if (CAPABILITY_RE.test(q) && !hasDbKeyword) {
    return "I'm **EduMind AI**, your school management assistant. I can help you explore student records, faculty information, attendance, examinations, fee records, and school schedules using live verified data.";
  }
  if (INTERESTING_RE.test(q) && !hasDbKeyword) {
    return 'Here is an interesting school-management insight: tracking attendance alongside examination trends early in the term helps schools spot students who need support well before final exams. Would you like me to check any attendance or academic trends for your school?';
  }

  if (!hasDbKeyword && (GREETING_START_RE.test(q) || SMALLTALK_RE.test(q) || WISHES_RE.test(q))) {
    if (/\b(you'?re\s+welcome)\b/i.test(q)) return 'You are welcome. Please let me know if you need assistance with any school-related information.';
    if (/\bhave\s+a\s+(nice|great|good|wonderful)\s+(day|evening)\b/i.test(q)) {
      return 'Thank you. Wishing you a pleasant day ahead.';
    }
    if (/\b(thanks?|thank\s+you)\b/i.test(q)) return 'You are welcome. Let me know if you need anything else.';
    if (/\b(you\s+are\s+(very\s+)?helpful|that'?s\s+helpful)\b/i.test(q)) {
      return 'I am glad to assist. Feel free to ask another school-related question anytime.';
    }
    if (/\b(bye|goodbye)\b/i.test(q)) return 'Goodbye. Have a productive day.';
    if (/\b(how\s+are\s+you|how'?s\s+it\s+going|how\s+do\s+you\s+do)\b/i.test(q)) {
      return "I'm functioning well and ready to help you with your school-related questions!";
    }
    if (/\bgood\s+(morning|afternoon|evening)\b/i.test(q)) {
      const period = q.match(/\bgood\s+(morning|afternoon|evening)\b/i)[1];
      return `Good ${period}! What would you like to know about your school today?`;
    }
    if (/^(hello|greetings)\b/i.test(q)) {
      return 'Hello! Welcome to EduMind AI. How can I help you today?';
    }
    return 'Hi there! How can I help you with your school today?';
  }
  return null;
}

function validateCalendarYmd(year, month, day) {
  if (month < 1 || month > 12) {
    return { valid: false, error: `Month ${month} is not a valid calendar month. Please share a valid date.` };
  }
  const maxDays = new Date(year, month, 0).getDate();
  if (day < 1 || day > maxDays) {
    return {
      valid: false,
      error: `${MONTH_NAMES_FULL[month]} ${day}, ${year} is not a valid calendar date (${MONTH_NAMES_FULL[month]} ${year} only has ${maxDays} days). Could you clarify which date you'd like me to check?`,
    };
  }
  return { valid: true, iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}

function checkInvalidDateInText(text) {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const c = validateCalendarYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (!c.valid) return c.error;
  }
  const defaultYear = new Date().getFullYear();
  const mdy = text.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i);
  if (mdy && MONTHS[mdy[1].toLowerCase()]) {
    const c = validateCalendarYmd(mdy[3] ? Number(mdy[3]) : defaultYear, Number(MONTHS[mdy[1].toLowerCase()]), Number(mdy[2]));
    if (!c.valid) return c.error;
  }
  const dmy = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:,?\s+(\d{4}))?\b/i);
  if (dmy && MONTHS[dmy[2].toLowerCase()]) {
    const c = validateCalendarYmd(dmy[3] ? Number(dmy[3]) : defaultYear, Number(MONTHS[dmy[2].toLowerCase()]), Number(dmy[1]));
    if (!c.valid) return c.error;
  }
  return null;
}

const PLANNER_SYSTEM_PROMPT = `You are EduMind AI, an expert multi-database SQL architect for a school management system.
You are STRICTLY restricted to the three school databases below. If the user asks anything unrelated to school management (general knowledge, weather, coding, trivia, etc.), return {"outOfScope": true, "queries": []}.

You have access to THREE independent relational databases. You CANNOT write cross-database SQL JOINs directly. Generate separate read-only SELECT queries per database and specify a shared joinKey ("student_id", "teacher_id", or "class_id") so the backend combines results safely.

${getSchemaPromptText()}

CRITICAL RULES:
1. STRICT DOMAIN RESTRICTION: Only answer questions grounded in the 3 school databases above. For anything unrelated, return {"outOfScope": true, "queries": []}.
2. Read-only SELECT queries ONLY (no INSERT/UPDATE/DELETE/DROP/comments/semicolons). NEVER invent placeholder tables (like academic_students_ref); use ONLY the exact table names above.
3. PostgreSQL syntax for "academic" and "attendance" (ROUND(x::numeric, 2), ILIKE, COALESCE). MySQL syntax for "finance" (ROUND(x, 2), LIKE, COALESCE).
4. Cross-database join keys (MUST aggregate to 1 row per joinKey via GROUP BY when combining across DBs):
   - student_id: academic (students, marks, assignment_submissions, library_issues, student_transport, discipline_activities) <-> finance (student_fees, discounts, payments via student_fees.fee_id, scholarship_awards) <-> attendance (student_attendance, leave_requests)
   - teacher_id: academic (teachers, teacher_subjects, assignments) <-> finance (faculty_salaries) <-> attendance (teacher_attendance, leave_requests)
   - class_id: academic (classes, students, assignments) <-> finance (fee_structures) <-> attendance (attendance_sessions)
5. Use "joinType": "inner" for multi-condition cross-DB filters, "left" for enriching a primary list.
6. When finding toppers/rankings by marks, ALWAYS select ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks, SUM(m.marks_obtained) AS total_marks, and SUM(m.maximum_marks) AS max_total.
7. Whenever a query concerns students or teachers (even if filtered on finance/attendance), ALWAYS include an "academic" query selecting student_name (or teacher_name) so replies use real names.
8. PostgreSQL strings are case-sensitive: use the exact allowed values from the schema (e.g., library_issues.status = 'Overdue' OR (li.status = 'Issued' AND li.due_date < CURRENT_DATE); assignment_submissions.status IN ('Pending', 'Late')).
9. Exact string values: PostgreSQL string comparisons are case-sensitive. classes.class_name values are ALWAYS 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12' (NEVER '10th Grade').
10. Map natural phrases accurately:
   - "not coming regularly" / "poor attendance" -> attendance_percentage < 75
   - "failed last exam" -> latest exam by exam_date (ORDER BY exam_date DESC LIMIT 1) with marks_obtained < 40
   - "handles X" / "deals with grade Y" / "class teacher of Y" -> teachers via teacher_subjects including subject_name (note: no single homeroom teacher column exists)
   - "package" / "pay" -> faculty_salaries
   - "overdue" / "owes" / "unpaid" -> student_fees WHERE payment_status IN ('Pending', 'Partial', 'Overdue')
10. Return ONLY valid JSON matching:
{
  "outOfScope": false,
  "databasesUsed": ["academic" | "finance" | "attendance"],
  "joinKey": "student_id" | "teacher_id" | "class_id" | null,
  "joinType": "inner" | "left",
  "queries": [{ "db": "academic" | "finance" | "attendance", "purpose": "short description", "sql": "SELECT ..." }],
  "chartSuggestion": { "type": "bar" | "line" | "pie" | "none", "title": "...", "xKey": "...", "yKeys": ["..."] }
}`;

let cachedDirectory = { at: 0, students: [], teachers: [] };

async function getPersonDirectory() {
  const now = Date.now();
  if (now - cachedDirectory.at < 60_000 && cachedDirectory.students.length) {
    return { students: cachedDirectory.students, teachers: cachedDirectory.teachers };
  }
  try {
    const [students, teachers] = await Promise.all([
      executeQuery('academic', 'SELECT student_id, admission_number, student_name FROM students ORDER BY student_id ASC'),
      executeQuery('academic', 'SELECT teacher_id, teacher_name FROM teachers ORDER BY teacher_id ASC'),
    ]);
    cachedDirectory = { at: now, students, teachers };
    return { students, teachers };
  } catch {
    return { students: cachedDirectory.students, teachers: cachedDirectory.teachers };
  }
}

/**
 * Deterministic SQL query builder driven directly by the structured intent object.
 * Used as fallback when Gemini/OpenAI is unavailable or returns invalid SQL.
 */
export function buildPlanFromIntent(intent) {
  const e = intent.entities || {};
  const gradeWhere = e.gradeNumber ? `c.class_name ILIKE '%Grade ${e.gradeNumber}%'` : '';

  switch (intent.intent) {
    case 'teacher_salary': {
      const t = e.teacher;
      const monthWhere = e.month ? ` AND salary_month = '${e.month}'` : '';
      return {
        databasesUsed: ['finance', 'academic'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          { db: 'finance', purpose: `Salary records for ${t.teacher_name}`, sql: `SELECT teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status, payment_date FROM faculty_salaries WHERE teacher_id = ${t.teacher_id}${monthWhere} ORDER BY salary_month DESC` },
          { db: 'academic', purpose: 'Teacher name', sql: `SELECT teacher_id, teacher_name, qualification FROM teachers WHERE teacher_id = ${t.teacher_id}` },
        ],
        chartSuggestion: { type: 'bar', title: `Monthly Salary — ${t.teacher_name}`, xKey: 'salary_month', yKeys: ['paid_amount', 'salary_due'] },
      };
    }

    case 'teacher_attendance': {
      const t = e.teacher;
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Teacher name', sql: `SELECT teacher_id, teacher_name, qualification FROM teachers WHERE teacher_id = ${t.teacher_id}` },
          { db: 'attendance', purpose: `Attendance and sessions for ${t.teacher_name}`, sql: `SELECT teacher_id, COUNT(*) AS days_recorded, SUM(sessions_allotted) AS total_allotted_sessions, SUM(sessions_taken) AS total_sessions_taken, ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted), 0)) * 100, 2) AS session_completion_pct FROM teacher_attendance WHERE teacher_id = ${t.teacher_id} GROUP BY teacher_id` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'teacher_profile': {
      const t = e.teacher;
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: `Profile for ${t.teacher_name}`, sql: `SELECT t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone, COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subject_name, COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught FROM teachers t LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id WHERE t.teacher_id = ${t.teacher_id} GROUP BY t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'student_marks': {
      const s = e.student;
      const subjWhere = e.subject ? ` AND sub.subject_name ILIKE '%${e.subject}%'` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: `Exam marks for ${s.student_name}`, sql: `SELECT s.student_id, s.student_name, c.class_name, sub.subject_name, e.exam_name, m.marks_obtained, m.maximum_marks FROM marks m JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id JOIN subjects sub ON m.subject_id = sub.subject_id JOIN exams e ON m.exam_id = e.exam_id WHERE s.student_id = ${s.student_id}${subjWhere} ORDER BY e.exam_id ASC, sub.subject_id ASC` },
        ],
        chartSuggestion: { type: 'bar', title: `Subject Marks — ${s.student_name}`, xKey: 'subject_name', yKeys: ['marks_obtained'] },
      };
    }

    case 'student_fees': {
      const s = e.student;
      return {
        databasesUsed: ['academic', 'finance'],
        joinKey: 'student_id',
        joinType: 'left',
        queries: [
          { db: 'academic', purpose: 'Student identity', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id WHERE s.student_id = ${s.student_id}` },
          { db: 'finance', purpose: `Fee balance for ${s.student_name}`, sql: `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status FROM student_fees WHERE student_id = ${s.student_id} GROUP BY student_id` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'student_attendance': {
      const s = e.student;
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'student_id',
        joinType: 'left',
        queries: [
          { db: 'academic', purpose: 'Student identity', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id WHERE s.student_id = ${s.student_id}` },
          { db: 'attendance', purpose: `Attendance summary for ${s.student_name}`, sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance WHERE student_id = ${s.student_id} GROUP BY student_id` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'student_profile': {
      const s = e.student;
      return {
        databasesUsed: ['academic', 'finance', 'attendance'],
        joinKey: 'student_id',
        joinType: 'left',
        queries: [
          { db: 'academic', purpose: `Academic profile for ${s.student_name}`, sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, s.parent_name, s.contact_number, s.email, s.admission_date FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id WHERE s.student_id = ${s.student_id}` },
          { db: 'finance', purpose: 'Fee balance', sql: `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status FROM student_fees WHERE student_id = ${s.student_id} GROUP BY student_id` },
          { db: 'attendance', purpose: 'Attendance summary', sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance WHERE student_id = ${s.student_id} GROUP BY student_id` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'exam_failures': {
      const passMark = Number(e.passMark ?? 40);
      const conds = [`m.marks_obtained < ${passMark}`];
      if (e.gradeNumber) conds.push(`c.class_name ILIKE '%Grade ${e.gradeNumber}%'`);
      if (e.subject) conds.push(`sub.subject_name ILIKE '%${e.subject}%'`);
      const examClause = e.examRef && e.examRef !== 'latest'
        ? `e.exam_name ILIKE '%${e.examRef}%'`
        : `e.exam_id = (SELECT exam_id FROM exams ORDER BY exam_date DESC LIMIT 1)`;
      conds.push(examClause);

      const sql = intent.isCount
        ? `SELECT e.exam_name, COUNT(DISTINCT m.student_id) AS failed_count FROM marks m JOIN exams e ON m.exam_id = e.exam_id JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id JOIN subjects sub ON m.subject_id = sub.subject_id WHERE ${conds.join(' AND ')} GROUP BY e.exam_name`
        : `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, e.exam_name, COUNT(*) AS failed_subjects, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks FROM marks m JOIN exams e ON m.exam_id = e.exam_id JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id JOIN subjects sub ON m.subject_id = sub.subject_id WHERE ${conds.join(' AND ')} GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, e.exam_name ORDER BY average_marks ASC LIMIT 100`;
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Students scoring below passing mark on exam', sql }],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'top_students': {
      const limit = Number(e.limit || 1);
      const conds = [];
      if (e.gradeNumber) conds.push(`c.class_name ILIKE '%Grade ${e.gradeNumber}%'`);
      if (e.subject) conds.push(`sub.subject_name ILIKE '%${e.subject}%'`);
      const whereSql = conds.length ? `WHERE ${conds.join(' AND ')} ` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [
          {
            db: 'academic',
            purpose: 'Top performing students by average marks',
            sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks, SUM(m.marks_obtained) AS total_marks, SUM(m.maximum_marks) AS max_total FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id JOIN marks m ON s.student_id = m.student_id JOIN subjects sub ON m.subject_id = sub.subject_id ${whereSql}GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name ORDER BY average_marks DESC LIMIT ${limit}`,
          },
        ],
        chartSuggestion: limit > 1 ? { type: 'bar', title: 'Top Students by Average Marks', xKey: 'student_name', yKeys: ['average_marks'] } : { type: 'none' },
      };
    }

    case 'low_attendance': {
      const thresholdVal = Number(e.threshold?.value ?? 75);
      const whereSql = gradeWhere ? ` WHERE ${gradeWhere}` : '';
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Student identities', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id${whereSql}` },
          { db: 'attendance', purpose: `Students with attendance below ${thresholdVal}%`, sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id HAVING (SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 < ${thresholdVal} ORDER BY attendance_percentage ASC` },
        ],
        chartSuggestion: { type: 'bar', title: `Students with Attendance Below ${thresholdVal}%`, xKey: 'student_name', yKeys: ['attendance_percentage'] },
      };
    }

    case 'at_risk_students': {
      const attThresh = Number(e.threshold?.value ?? 75);
      const subjJoin = e.subject ? 'JOIN subjects sub ON m.subject_id = sub.subject_id ' : '';
      const subjWhere = e.subject ? `WHERE sub.subject_name ILIKE '%${e.subject}%' ` : '';
      const academicPurpose = e.subject
        ? `Students averaging below 40 in ${e.subject}`
        : 'Students scoring below 40 in at least one examination';
      const havingClause = e.subject ? 'HAVING AVG(m.marks_obtained) < 40' : 'HAVING MIN(m.marks_obtained) < 40';
      return {
        databasesUsed: ['academic', 'finance', 'attendance'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: academicPurpose, sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks, MIN(m.marks_obtained) AS lowest_mark FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id JOIN marks m ON s.student_id = m.student_id ${subjJoin}${subjWhere}GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name ${havingClause}` },
          { db: 'finance', purpose: 'Pending/partial/overdue fees', sql: `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status FROM student_fees WHERE payment_status IN ('Pending', 'Partial', 'Overdue') GROUP BY student_id` },
          { db: 'attendance', purpose: `Attendance below ${attThresh}%`, sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id HAVING (SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 < ${attThresh}` },
        ],
        chartSuggestion: { type: 'bar', title: 'At-Risk Students', xKey: 'student_name', yKeys: ['average_marks', 'attendance_percentage'] },
      };
    }

    case 'teacher_lookup': {
      const conds = [];
      if (e.subject) conds.push(`sub.subject_name ILIKE '%${e.subject}%'`);
      if (e.gradeNumber) conds.push(`c.class_name ILIKE '%Grade ${e.gradeNumber}%'`);
      const whereSql = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Assigned faculty and subjects', sql: `SELECT t.teacher_id, t.teacher_name, t.qualification, COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subject_name, COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught FROM teachers t LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id${whereSql} GROUP BY t.teacher_id, t.teacher_name, t.qualification ORDER BY t.teacher_id ASC` },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'faculty_salary': {
      const conds = [];
      if (e.onlyDue) conds.push(`payment_status IN ('Pending', 'Partial', 'Overdue')`);
      if (e.month) conds.push(`salary_month = '${e.month}'`);
      const whereSql = conds.length ? `WHERE ${conds.join(' AND ')} ` : '';
      const orderSql = e.direction === 'asc' ? 'ORDER BY net_salary ASC LIMIT 1' : e.direction === 'desc' ? 'ORDER BY net_salary DESC LIMIT 1' : 'ORDER BY salary_due DESC, salary_month DESC';
      return {
        databasesUsed: ['finance', 'academic'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          { db: 'finance', purpose: 'Faculty salary records', sql: `SELECT teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status, payment_date FROM faculty_salaries ${whereSql}${orderSql}` },
          { db: 'academic', purpose: 'Faculty names', sql: 'SELECT teacher_id, teacher_name, qualification FROM teachers ORDER BY teacher_id ASC' },
        ],
        chartSuggestion: e.direction ? { type: 'none' } : { type: 'bar', title: 'Faculty Salaries', xKey: 'teacher_name', yKeys: ['paid_amount', 'salary_due'] },
      };
    }

    case 'faculty_attendance': {
      const dateFilter = e.date ? `WHERE attendance_date = '${e.date}' ` : '';
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Faculty names', sql: 'SELECT teacher_id, teacher_name, qualification FROM teachers ORDER BY teacher_id ASC' },
          { db: 'attendance', purpose: 'Faculty sessions allotted vs taken', sql: `SELECT teacher_id, COUNT(*) AS days_recorded, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS days_present, SUM(sessions_allotted) AS total_allotted_sessions, SUM(sessions_taken) AS total_sessions_taken, ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted), 0)) * 100, 2) AS session_completion_pct FROM teacher_attendance ${dateFilter}GROUP BY teacher_id ORDER BY session_completion_pct ASC` },
        ],
        chartSuggestion: { type: 'bar', title: 'Faculty Sessions: Taken vs Allotted', xKey: 'teacher_name', yKeys: ['total_sessions_taken', 'total_allotted_sessions'] },
      };
    }

    case 'student_fees_summary': {
      if (e.byClass) {
        return {
          databasesUsed: ['academic', 'finance'],
          joinKey: 'class_id',
          joinType: 'inner',
          queries: [
            { db: 'academic', purpose: 'Classes', sql: 'SELECT class_id, class_name FROM classes ORDER BY class_id ASC' },
            { db: 'finance', purpose: 'Fee totals by class', sql: 'SELECT fs.class_id, SUM(sf.paid_amount) AS collected_amount, SUM(sf.total_fee - sf.paid_amount) AS pending_amount, SUM(sf.total_fee) AS total_billed FROM student_fees sf JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id GROUP BY fs.class_id ORDER BY fs.class_id ASC' },
          ],
          chartSuggestion: { type: 'bar', title: 'Fee Collection by Class', xKey: 'class_name', yKeys: ['collected_amount', 'pending_amount'] },
        };
      }
      const whereClause = e.onlyPending ? `WHERE payment_status IN ('Pending', 'Partial', 'Overdue')` : '';
      const acWhere = gradeWhere ? ` WHERE ${gradeWhere}` : '';
      return {
        databasesUsed: ['academic', 'finance'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Student names', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id${acWhere}` },
          { db: 'finance', purpose: 'Student fees', sql: `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status FROM student_fees ${whereClause} GROUP BY student_id ORDER BY balance_due DESC` },
        ],
        chartSuggestion: { type: 'bar', title: 'Student Fees', xKey: 'student_name', yKeys: ['paid_amount', 'balance_due'] },
      };
    }

    case 'absent_students': {
      const acWhere = gradeWhere ? ` WHERE ${gradeWhere}` : '';
      const attendanceSql = e.date
        ? `SELECT sa.student_id, COUNT(*) AS absent_sessions, STRING_AGG(COALESCE(sa.remarks, 'Absent'), ', ') AS remarks FROM student_attendance sa JOIN attendance_sessions s ON sa.session_id = s.session_id WHERE sa.status = 'Absent' AND s.attendance_date = '${e.date}' GROUP BY sa.student_id ORDER BY absent_sessions DESC`
        : `SELECT sa.student_id, SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END) AS absent_sessions, COUNT(*) AS total_sessions, ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance sa GROUP BY sa.student_id HAVING SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END) > 0 ORDER BY absent_sessions DESC, attendance_percentage ASC`;
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Student names', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id${acWhere}` },
          { db: 'attendance', purpose: e.date ? `Students absent on ${e.date}` : 'Students with absences', sql: attendanceSql },
        ],
        chartSuggestion: { type: 'bar', title: e.date ? `Absent on ${e.date}` : 'Absences by Student', xKey: 'student_name', yKeys: ['absent_sessions'] },
      };
    }

    case 'attendance_summary': {
      const acWhere = gradeWhere ? ` WHERE ${gradeWhere}` : '';
      const having = e.threshold
        ? `HAVING (SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 ${e.threshold.op === '<' ? '<' : '>='} ${Number(e.threshold.value)}`
        : '';
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'academic', purpose: 'Student names', sql: `SELECT s.student_id, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id${acWhere}` },
          { db: 'attendance', purpose: 'Student attendance %', sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id ${having} ORDER BY attendance_percentage ASC` },
        ],
        chartSuggestion: { type: 'bar', title: 'Student Attendance %', xKey: 'student_name', yKeys: ['attendance_percentage'] },
      };
    }

    case 'library_lookup': {
      const whereSql = e.onlyOverdue ? `WHERE li.status = 'Overdue' OR (li.status = 'Issued' AND li.due_date < CURRENT_DATE) ` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Library issues', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, lb.title AS book_title, li.issue_date, li.due_date, li.status FROM library_issues li JOIN library_books lb ON li.book_id = lb.book_id JOIN students s ON li.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id ${whereSql}ORDER BY li.due_date ASC` }],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'assignment_lookup': {
      const whereSql = e.onlyPending ? `WHERE sub.status IN ('Pending', 'Late') ` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Assignment submissions', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, a.title AS assignment_title, a.due_date, sub.status, sub.marks_awarded FROM assignment_submissions sub JOIN assignments a ON sub.assignment_id = a.assignment_id JOIN students s ON sub.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id ${whereSql}ORDER BY a.due_date ASC` }],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'scholarship_lookup': {
      const whereSql = e.onlyApproved ? `WHERE sa.status = 'Approved' ` : '';
      return {
        databasesUsed: ['finance', 'academic'],
        joinKey: 'student_id',
        joinType: 'inner',
        queries: [
          { db: 'finance', purpose: 'Scholarship awards', sql: `SELECT sa.student_id, sp.program_name, sp.award_amount, sa.academic_year, sa.status, sa.awarded_date FROM scholarship_awards sa JOIN scholarship_programs sp ON sa.program_id = sp.program_id ${whereSql}ORDER BY sa.award_id ASC` },
          { db: 'academic', purpose: 'Student names', sql: 'SELECT s.student_id, s.admission_number, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id' },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    case 'transport_lookup':
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Transport allocations', sql: 'SELECT s.student_id, s.student_name, c.class_name, tr.route_name, tr.vehicle_number, tr.driver_name, st.pickup_stop, tr.monthly_fee FROM student_transport st JOIN transport_routes tr ON st.route_id = tr.route_id JOIN students s ON st.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id ORDER BY tr.route_id ASC' }],
        chartSuggestion: { type: 'none' },
      };

    case 'discipline_lookup':
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Discipline and activity records', sql: 'SELECT s.student_id, s.student_name, c.class_name, d.record_type, d.title, d.event_date, d.action_taken FROM discipline_activities d JOIN students s ON d.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id ORDER BY d.event_date DESC' }],
        chartSuggestion: { type: 'none' },
      };

    case 'events_lookup':
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'School events and announcements', sql: 'SELECT event_id, title, event_type, event_date, description FROM school_events ORDER BY event_date ASC' }],
        chartSuggestion: { type: 'none' },
      };

    case 'leave_requests':
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'student_id',
        joinType: 'left',
        queries: [
          { db: 'attendance', purpose: 'Leave requests', sql: 'SELECT leave_id, student_id, teacher_id, applicant_type, start_date, end_date, reason, status FROM leave_requests ORDER BY created_at DESC' },
          { db: 'academic', purpose: 'Student names', sql: 'SELECT student_id, student_name FROM students' },
        ],
        chartSuggestion: { type: 'none' },
      };

    default: {
      if (intent.normalizedQuestion.toLowerCase().includes('discount')) {
        return {
          databasesUsed: ['finance', 'academic'],
          joinKey: 'student_id',
          joinType: 'inner',
          queries: [
            { db: 'finance', purpose: 'Student discounts', sql: 'SELECT discount_id, student_id, discount_amount, reason FROM discounts ORDER BY discount_id ASC' },
            { db: 'academic', purpose: 'Student names', sql: 'SELECT student_id, student_name, class_id FROM students' },
          ],
          chartSuggestion: { type: 'none' },
        };
      }
      const whereSql = gradeWhere ? `WHERE ${gradeWhere} ` : '';
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [{ db: 'academic', purpose: 'Student overview', sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id LEFT JOIN marks m ON s.student_id = m.student_id ${whereSql}GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name ORDER BY average_marks DESC NULLS LAST LIMIT 100` }],
        chartSuggestion: { type: 'bar', title: 'Student Average Marks', xKey: 'student_name', yKeys: ['average_marks'] },
      };
    }
  }
}

async function generatePlan(intent, history = []) {
  const enrichedPrompt = [
    `Normalized user question: ${intent.normalizedQuestion}`,
    `Detected intent: ${intent.intent}`,
    intent.entities ? `Extracted entities: ${JSON.stringify(intent.entities)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if ((env.AI_PROVIDER === 'gemini' || env.AI_PROVIDER === 'auto') && isGeminiConfigured()) {
    try {
      const rawPlan = await generateStructuredPlanWithGemini({
        systemPrompt: PLANNER_SYSTEM_PROMPT,
        userPrompt: enrichedPrompt,
        history,
      });
      const checked = validateAiPlan(rawPlan);
      if (checked.valid) {
        return { plan: checked.plan, mode: 'gemini' };
      }
      console.warn('[EduMind AI] Gemini returned invalid query plan schema:', checked.error);
    } catch (err) {
      console.warn('[EduMind AI] Gemini planning failed, falling back:', err.message);
    }
  }

  if (openaiClient) {
    try {
      const recentHistory = history.slice(-6).map((m) => ({ role: m.role, content: m.content }));
      const completion = await openaiClient.chat.completions.create({
        model: activeModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: PLANNER_SYSTEM_PROMPT },
          ...recentHistory,
          { role: 'user', content: enrichedPrompt },
        ],
      });
      const raw = completion.choices[0]?.message?.content;
      if (raw) {
        const checked = validateAiPlan(JSON.parse(raw));
        if (checked.valid) {
          return { plan: checked.plan, mode: 'openai' };
        }
        console.warn('[EduMind AI] OpenAI-compatible returned invalid query plan schema:', checked.error);
      }
    } catch (err) {
      console.warn('[EduMind AI] OpenAI-compatible planning failed, falling back:', err.message);
    }
  }

  return { plan: buildPlanFromIntent(intent), mode: 'local-fallback' };
}

async function selfCorrectPlan(question, failedPlan, errorMessage) {
  const repairPrompt = `Original question: ${question}\nPrevious SQL plan: ${JSON.stringify(failedPlan)}\nDatabase/validation error: ${errorMessage}\nFix the SQL query so it is valid for the target dialect and uses only valid schema tables and columns.`;
  if ((env.AI_PROVIDER === 'gemini' || env.AI_PROVIDER === 'auto') && isGeminiConfigured()) {
    try {
      const raw = await generateStructuredPlanWithGemini({ systemPrompt: PLANNER_SYSTEM_PROMPT, userPrompt: repairPrompt });
      const checked = validateAiPlan(raw);
      if (checked.valid) return checked.plan;
    } catch {
      // Fall through
    }
  }
  if (!openaiClient) return null;
  try {
    const completion = await openaiClient.chat.completions.create({
      model: activeModel,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PLANNER_SYSTEM_PROMPT },
        { role: 'user', content: repairPrompt },
      ],
    });
    const raw = completion.choices[0]?.message?.content;
    if (!raw) return null;
    const checked = validateAiPlan(JSON.parse(raw));
    return checked.valid ? checked.plan : null;
  } catch {
    return null;
  }
}

async function getDateZeroRowExplanation(question, queryLogs) {
  const attLog = queryLogs.find((l) => l.db === 'attendance');
  if (!attLog) return null;
  const dateMatch = attLog.sql.match(/attendance_date\s*=\s*'(\d{4}-\d{2}-\d{2})'/i);
  if (!dateMatch) return null;

  const targetDate = dateMatch[1];
  const [y, m, d] = targetDate.split('-').map(Number);
  const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(y, m - 1, d).getDay()];

  try {
    const [sessionsOnDate, latestRows] = await Promise.all([
      executeQuery('attendance', `SELECT COUNT(*)::int AS cnt FROM attendance_sessions WHERE attendance_date = '${targetDate}'`),
      executeQuery('attendance', `SELECT TO_CHAR(MAX(attendance_date), 'YYYY-MM-DD') AS latest_date FROM attendance_sessions`),
    ]);
    const cnt = sessionsOnDate[0]?.cnt || 0;
    const latestDate = latestRows[0]?.latest_date || null;

    if (cnt === 0) {
      if (dayName === 'Saturday' || dayName === 'Sunday') {
        return `**${targetDate}** was a **${dayName}**, so no classes were held that day.${latestDate ? ` The most recent school day on record is **${latestDate}** — would you like me to check attendance for that day?` : ''}`;
      }
      return `No attendance has been recorded on **${targetDate}** (${dayName}).${latestDate ? ` The latest attendance in our records is from **${latestDate}** — would you like me to check that day instead?` : ''}`;
    }
    if (/\b(morning|afternoon)\b/i.test(question)) {
      return `Sessions on **${targetDate}** are tracked as **Full Day** rather than separate morning/afternoon sessions, and nobody was marked absent that day.`;
    }
    return `Good news — nobody was marked absent on **${targetDate}**.`;
  } catch {
    return null;
  }
}

async function runVerifiedServiceIntent(intent, question, userRole, onProgress) {
  const e = intent.entities || {};

  if (intent.intent === 'top_students' || intent.intent === 'ordinal_rank') {
    onProgress('executing', { message: 'Calculating verified rankings from academic records...', databasesUsed: ['academic'] });
    const limit = intent.intent === 'ordinal_rank' ? 1 : Number(e.limit || 10);
    const offset = intent.intent === 'ordinal_rank' ? Number(e.rankOffset || 1) : 0;
    const result = await getRankedStudents({ gradeNumber: e.gradeNumber || null, subject: e.subject || null, limit: limit === 1 ? 5 : limit, offset });
    const scopeParts = [];
    if (e.gradeNumber) scopeParts.push(`Grade ${e.gradeNumber}`);
    if (e.subject) scopeParts.push(e.subject);
    const scopeLabel = scopeParts.length ? ` in **${scopeParts.join(' ')}**` : ' across the school';

    if (!result.totalEvaluated || offset >= result.totalEvaluated) {
      return {
        databasesUsed: ['academic'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: result.totalEvaluated
          ? `There are only **${result.totalEvaluated}** ranked students with recorded marks${scopeLabel}, so no student holds that position.`
          : `I couldn't find enough recorded examination marks to rank students${scopeLabel}.`,
        contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null, lastSubject: e.subject || null },
      };
    }

    if (intent.intent === 'ordinal_rank' || limit === 1) {
      const targetRow = result.rows[0];
      const tiedRows = result.allRanked.filter((r) => r.rank === targetRow.rank);
      const rankWord = intent.intent === 'ordinal_rank' ? e.rankLabel : 'first';
      let answer;
      if (tiedRows.length > 1) {
        const names = tiedRows.map((r) => `**${r.student_name}** (${r.average_marks}%)`).join(', ');
        answer = `There is a tie for **${rankWord}** place (rank **${targetRow.rank}**)${scopeLabel}: ${names}.`;
      } else {
        answer = `Based on the available examination results, **${targetRow.student_name}** (${targetRow.class_name} ${targetRow.section_name}) is ranked **${rankWord}** (rank **${targetRow.rank}**)${scopeLabel} with an average of **${targetRow.average_marks}%** (${Number(targetRow.total_marks).toLocaleString()} / ${Number(targetRow.max_total).toLocaleString()}).`;
      }
      return {
        databasesUsed: ['academic'],
        rows: tiedRows,
        showTable: tiedRows.length > 1,
        chart: { type: 'none' },
        answer,
        contextPatch: {
          lastIntent: intent.intent,
          lastGradeNumber: e.gradeNumber || null,
          lastSubject: e.subject || null,
          lastEntity: {
            type: 'student',
            record: { student_id: targetRow.student_id, admission_number: targetRow.admission_number, student_name: targetRow.student_name },
          },
          lastNotFoundName: null,
        },
      };
    }

    const displayRows = result.rows.slice(0, limit);
    const lines = displayRows.slice(0, 10).map((r) => `- #${r.rank} **${r.student_name}** (${r.class_name} ${r.section_name}) · avg **${r.average_marks}%**`);
    const tail = displayRows.length > 10 ? `\n\nExpand the table below to view all ${displayRows.length} students.` : '';
    return {
      databasesUsed: ['academic'],
      rows: displayRows,
      showTable: true,
      chart: { type: 'bar', title: `Top ${displayRows.length} Students${e.gradeNumber ? ` — Grade ${e.gradeNumber}` : ''}`, xKey: 'student_name', yKeys: ['average_marks'] },
      answer: `Here are the top **${displayRows.length}** students${scopeLabel} (out of ${result.totalEvaluated} evaluated with recorded marks):\n\n${lines.join('\n')}${tail}`,
      contextPatch: {
        lastIntent: intent.intent,
        lastGradeNumber: e.gradeNumber || null,
        lastSubject: e.subject || null,
        lastEntity: displayRows[0]
          ? { type: 'student', record: { student_id: displayRows[0].student_id, admission_number: displayRows[0].admission_number, student_name: displayRows[0].student_name } }
          : null,
      },
    };
  }

  if (intent.intent === 'exam_comparison') {
    onProgress('executing', { message: 'Comparing the two most recent examinations...', databasesUsed: ['academic'] });
    const cmp = await compareLastTwoExams({ gradeNumber: e.gradeNumber || null });
    if (cmp.insufficientData) {
      return { databasesUsed: ['academic'], rows: [], showTable: false, chart: { type: 'none' }, answer: cmp.message, contextPatch: { lastIntent: intent.intent } };
    }
    const direction = cmp.averageDelta > 0 ? `up **+${cmp.averageDelta}**` : cmp.averageDelta < 0 ? `down **${cmp.averageDelta}**` : 'unchanged (**0**)';
    const rows = [
      { exam_name: cmp.previousExam.exam_name, exam_date: cmp.previousExam.exam_date, students_evaluated: cmp.previousExam.students_evaluated, average_marks: cmp.previousExam.average_marks, pass_rate: cmp.previousExam.pass_rate },
      { exam_name: cmp.latestExam.exam_name, exam_date: cmp.latestExam.exam_date, students_evaluated: cmp.latestExam.students_evaluated, average_marks: cmp.latestExam.average_marks, pass_rate: cmp.latestExam.pass_rate },
    ];
    const improverLine = cmp.topImprovers.length
      ? `\n\nBiggest improver: **${cmp.topImprovers[0].student_name}** (+${cmp.topImprovers[0].improvement_delta} marks, from ${cmp.topImprovers[0].previous_average} to ${cmp.topImprovers[0].latest_average}).`
      : '';
    const gradeLabel = e.gradeNumber ? ` for **Grade ${e.gradeNumber}**` : '';
    return {
      databasesUsed: ['academic'],
      rows,
      showTable: true,
      chart: { type: 'bar', title: 'Last Two Examinations Comparison', xKey: 'exam_name', yKeys: ['average_marks', 'pass_rate'] },
      answer: `Comparing the last two exams${gradeLabel}: **${cmp.previousExam.exam_name}** (${cmp.previousExam.exam_date}) averaged **${cmp.previousExam.average_marks}%** (${cmp.previousExam.pass_rate}% pass rate), while **${cmp.latestExam.exam_name}** (${cmp.latestExam.exam_date}) averaged **${cmp.latestExam.average_marks}%** (${cmp.latestExam.pass_rate}% pass rate) — ${direction} points overall.${improverLine}`,
      contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null },
    };
  }

  if (intent.intent === 'student_compare') {
    onProgress('executing', { message: 'Comparing student records across databases...', databasesUsed: ['academic', 'attendance'] });
    const rows = applyRoleMasking(await compareTwoStudents(e.studentA, e.studentB), userRole);
    const [a, b] = rows;
    return {
      databasesUsed: ['academic', 'attendance'],
      rows,
      showTable: true,
      chart: { type: 'bar', title: `${a.student_name} vs ${b.student_name}`, xKey: 'student_name', yKeys: ['average_marks', 'attendance_percentage'] },
      answer: `Comparing **${a.student_name}** and **${b.student_name}**:\n\n- **${a.student_name}**: average **${a.average_marks ?? 'N/A'}%**, attendance **${a.attendance_percentage ?? 'N/A'}%** (${a.present_sessions}/${a.total_sessions} sessions)\n- **${b.student_name}**: average **${b.average_marks ?? 'N/A'}%**, attendance **${b.attendance_percentage ?? 'N/A'}%** (${b.present_sessions}/${b.total_sessions} sessions)`,
      contextPatch: { lastIntent: intent.intent },
    };
  }

  if (intent.intent === 'daily_attendance_check') {
    onProgress('executing', { message: `Checking attendance for ${e.date}...`, databasesUsed: ['academic', 'attendance'] });
    const summary = await getDailyAttendanceSummary(e.date, { gradeNumber: e.gradeNumber || null });
    const gradeLabel = e.gradeNumber ? ` in **Grade ${e.gradeNumber}**` : '';

    if (summary.status === 'holiday') {
      const todayIso = new Date().toISOString().slice(0, 10);
      const verb = summary.date >= todayIso ? 'is' : 'was';
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `**${summary.date}** (${summary.dayName}) ${verb} a school holiday (**${summary.holidayTitle}**), so regular attendance is not taken.`,
        contextPatch: { lastIntent: intent.intent, lastDate: summary.date, lastGradeNumber: e.gradeNumber || null },
      };
    }
    if (summary.status === 'weekend') {
      const hint = summary.latestDate ? ` The most recent school day with recorded attendance is **${summary.latestDate}** — would you like me to check that day?` : '';
      return {
        databasesUsed: ['attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `**${summary.date}** was a **${summary.dayName}**, so no classes or attendance sessions were recorded.${hint}`,
        contextPatch: { lastIntent: intent.intent, lastDate: summary.date, lastGradeNumber: e.gradeNumber || null },
      };
    }
    if (summary.status === 'unrecorded') {
      const hint = summary.latestDate ? ` The latest recorded attendance date is **${summary.latestDate}** — would you like me to check that day instead?` : '';
      return {
        databasesUsed: ['attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `Attendance has not been recorded yet for **${summary.date}** (${summary.dayName})${gradeLabel}.${hint}`,
        contextPatch: { lastIntent: intent.intent, lastDate: summary.date, lastGradeNumber: e.gradeNumber || null },
      };
    }

    const answer = summary.allPresent
      ? `Yes — based on the recorded attendance for **${summary.date}**${gradeLabel}, all **${summary.totalRecorded}** students were present.`
      : `No — based on the recorded attendance for **${summary.date}**${gradeLabel}, **${summary.presentCount}** out of **${summary.totalRecorded}** students were present (**${summary.attendanceRate}%**), **${summary.absentCount}** were absent${summary.lateCount ? `, **${summary.lateCount}** were late` : ''}${summary.excusedCount ? `, and **${summary.excusedCount}** were excused` : ''}.`;
    return {
      databasesUsed: ['academic', 'attendance'],
      rows: summary.absentStudents,
      showTable: summary.absentStudents.length > 0,
      chart: { type: 'none' },
      answer,
      contextPatch: { lastIntent: intent.intent, lastDate: summary.date, lastGradeNumber: e.gradeNumber || null },
    };
  }

  if (intent.intent === 'present_students') {
    onProgress('executing', { message: `Checking students present on ${e.date}...`, databasesUsed: ['academic', 'attendance'] });
    const result = await getStudentsByAttendanceStatus(e.date, 'Present', { gradeNumber: e.gradeNumber || null });
    const gradeLabel = e.gradeNumber ? ` in **Grade ${e.gradeNumber}**` : '';

    if (result.status === 'holiday') {
      const todayIso = new Date().toISOString().slice(0, 10);
      const verb = result.date >= todayIso ? 'is' : 'was';
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `**${result.date}** (${result.dayName}) ${verb} a school holiday (**${result.holidayTitle}**), so regular attendance is not taken.`,
        contextPatch: { lastIntent: intent.intent, lastDate: result.date, lastGradeNumber: e.gradeNumber || null },
      };
    }
    if (result.status === 'weekend') {
      const hint = result.latestDate ? ` The most recent school day on record is **${result.latestDate}** — would you like me to check that day?` : '';
      return {
        databasesUsed: ['attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `**${result.date}** was a **${result.dayName}**, so no classes or attendance sessions were recorded.${hint}`,
        contextPatch: { lastIntent: intent.intent, lastDate: result.date, lastGradeNumber: e.gradeNumber || null },
      };
    }
    if (result.status === 'unrecorded') {
      const hint = result.latestDate ? ` The latest recorded attendance date is **${result.latestDate}** — would you like me to check that day instead?` : '';
      return {
        databasesUsed: ['attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `Attendance has not been recorded yet for **${result.date}** (${result.dayName})${gradeLabel}.${hint}`,
        contextPatch: { lastIntent: intent.intent, lastDate: result.date, lastGradeNumber: e.gradeNumber || null },
      };
    }

    const preview = result.students.slice(0, 10).map((s) => `- **${s.student_name}** (${s.class_name} ${s.section_name}) · ${s.admission_number}`);
    const tail = result.students.length > 10 ? `\n\nExpand the table below (or download CSV) to view all **${result.students.length}** students.` : '';
    const answer = result.students.length
      ? `On **${result.date}** (${result.dayName})${gradeLabel}, **${result.students.length}** out of **${result.totalRecorded}** students were marked **Present** (**${result.attendanceRate}%**):\n\n${preview.join('\n')}${tail}`
      : `No students were marked **Present** on **${result.date}** (${result.dayName})${gradeLabel}.`;
    return {
      databasesUsed: ['academic', 'attendance'],
      rows: result.students,
      showTable: result.students.length > 0,
      chart: { type: 'none' },
      answer,
      contextPatch: { lastIntent: intent.intent, lastDate: result.date, lastGradeNumber: e.gradeNumber || null },
    };
  }

  if (intent.intent === 'timetable_lookup') {
    onProgress('executing', { message: 'Checking class and teacher assignments...', databasesUsed: ['academic'] });
    const sched = await getClassOrTeacherSchedule({ gradeNumber: e.gradeNumber || null });
    const gradeLabel = e.gradeNumber ? ` for **Grade ${e.gradeNumber}**` : '';
    const sample = sched.rows.slice(0, 8).map((r) => `- **${r.class_name}** · ${r.subject_name} — ${r.teacher_name}`).join('\n');
    const tail = sched.rows.length > 8 ? `\n\nExpand the table below to view all ${sched.rows.length} subject assignments.` : '';
    return {
      databasesUsed: ['academic'],
      rows: sched.rows,
      showTable: sched.rows.length > 0,
      chart: { type: 'none' },
      answer: `${sched.note}${gradeLabel ? `\n\nShowing assignments${gradeLabel}:` : ''}\n\n${sample}${tail}`,
      contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null },
    };
  }

  if (intent.intent === 'monthly_fee_collection') {
    onProgress('executing', { message: 'Calculating monthly fee collections...', databasesUsed: ['finance'] });
    const data = await getMonthlyFeeCollection(e.month || null);
    if (data.insufficientData) {
      return { databasesUsed: ['finance'], rows: [], showTable: false, chart: { type: 'none' }, answer: 'No fee payment records were found yet.', contextPatch: { lastIntent: intent.intent } };
    }
    if (!data.current) {
      const latest = data.monthly[data.monthly.length - 1];
      return {
        databasesUsed: ['finance'],
        rows: data.monthly,
        showTable: true,
        chart: { type: 'bar', title: 'Monthly Fee Collection', xKey: 'month', yKeys: ['collected_amount'] },
        answer: `No fee payments have been recorded for **${data.targetMonth}** yet. The most recent month with recorded payments is **${latest.month}**, with **${formatMoney(latest.collected_amount)}** collected across **${latest.payment_count}** payments.`,
        contextPatch: { lastIntent: intent.intent },
      };
    }
    const cmpText = data.previous
      ? ` Compared with **${data.previous.month}** (**${formatMoney(data.previous.collected_amount)}**), that is ${data.delta >= 0 ? `up **+${formatMoney(data.delta)}**` : `down **-${formatMoney(Math.abs(data.delta))}**`}.`
      : '';
    return {
      databasesUsed: ['finance'],
      rows: data.monthly,
      showTable: true,
      chart: { type: 'bar', title: 'Monthly Fee Collection', xKey: 'month', yKeys: ['collected_amount'] },
      answer: `For **${data.current.month}**, total recorded fee collection is **${formatMoney(data.current.collected_amount)}** across **${data.current.payment_count}** payments.${cmpText}`,
      contextPatch: { lastIntent: intent.intent },
    };
  }

  if (intent.intent === 'attendance_summary' && e.direction && e.groupBy && e.groupBy !== 'student') {
    const label = e.direction === 'desc' ? 'highest' : 'lowest';
    const dim = e.groupBy;
    const gradeLabel = e.gradeNumber && dim !== 'class' ? ` in **Grade ${e.gradeNumber}**` : ' across the school';
    onProgress('executing', { message: `Finding ${dim} with ${label} attendance...`, databasesUsed: dim === 'class' ? ['academic', 'attendance'] : ['attendance'] });
    const result = await getAttendanceExtremesByDimension({ groupBy: dim, direction: e.direction, gradeNumber: e.gradeNumber || null });
    if (!result.rows.length) {
      return {
        databasesUsed: dim === 'class' ? ['academic', 'attendance'] : ['attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `No recorded attendance data was found${gradeLabel}.`,
        contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null },
      };
    }
    const formatItem = (r) => {
      if (dim === 'month') return `**${r.period}** (**${r.attendance_percentage}%**, ${r.present_count}/${r.total_records} present, ${r.absent_count} absent)`;
      if (dim === 'class') return `**${r.class_name}** (**${r.attendance_percentage}%**, ${r.present_count}/${r.total_records} present, ${r.absent_count} absent)`;
      return `**${r.attendance_date}** (${r.weekday}) at **${r.attendance_percentage}%** (${r.present_count}/${r.total_records} present, **${r.absent_count}** absent)`;
    };
    const dimPlural = result.totalEvaluated === 1 ? dim : dim === 'class' ? 'classes' : `${dim}s`;
    const answer =
      result.rows.length === 1
        ? `${dim === 'day' ? 'The day' : dim === 'month' ? 'The month' : 'The class'} with the **${label}** attendance${gradeLabel} (across ${result.totalEvaluated} recorded ${dimPlural}) is ${formatItem(result.rows[0])}.`
        : `**${result.rows.length}** ${dim === 'class' ? 'classes' : `${dim}s`} are tied for the **${label}** attendance${gradeLabel} at **${result.extremeValue}%**:\n\n${result.rows.map((r) => `- ${formatItem(r)}`).join('\n')}`;
    return {
      databasesUsed: dim === 'class' ? ['academic', 'attendance'] : ['attendance'],
      rows: result.rows,
      showTable: result.rows.length > 1,
      chart: { type: 'none' },
      answer,
      contextPatch: {
        lastIntent: intent.intent,
        lastGradeNumber: e.gradeNumber || null,
        lastDate: dim === 'day' && result.rows.length === 1 ? result.rows[0].attendance_date : null,
      },
    };
  }

  if (intent.intent === 'attendance_summary' && e.direction) {
    const label = e.direction === 'desc' ? 'highest' : 'lowest';
    const gradeLabel = e.gradeNumber ? ` in **Grade ${e.gradeNumber}**` : ' across the school';
    onProgress('executing', { message: `Finding student with ${label} attendance...`, databasesUsed: ['academic', 'attendance'] });
    const result = await getStudentAttendanceExtremes({ gradeNumber: e.gradeNumber || null, direction: e.direction });
    if (!result.rows.length) {
      return {
        databasesUsed: ['academic', 'attendance'],
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `No recorded attendance data was found${gradeLabel}.`,
        contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null },
      };
    }
    const answer =
      result.rows.length === 1
        ? `**${result.rows[0].student_name}** (${result.rows[0].class_name} ${result.rows[0].section_name}) has the **${label}** attendance${gradeLabel} at **${result.rows[0].attendance_percentage}%** (${result.rows[0].present_sessions}/${result.rows[0].total_sessions} sessions, **${result.rows[0].absent_sessions}** absent).`
        : `**${result.rows.length}** students are tied for the **${label}** attendance${gradeLabel} at **${result.extremeValue}%**:\n\n${result.rows.map((r) => `- **${r.student_name}** (${r.class_name} ${r.section_name}) · ${r.present_sessions}/${r.total_sessions} sessions (${r.absent_sessions} absent)`).join('\n')}`;
    return {
      databasesUsed: ['academic', 'attendance'],
      rows: result.rows,
      showTable: result.rows.length > 1,
      chart: { type: 'none' },
      answer,
      contextPatch: {
        lastIntent: intent.intent,
        lastGradeNumber: e.gradeNumber || null,
        lastEntity: result.rows.length === 1
          ? { type: 'student', record: { student_id: result.rows[0].student_id, admission_number: result.rows[0].admission_number, student_name: result.rows[0].student_name } }
          : null,
      },
    };
  }

  if (intent.intent === 'low_attendance' || (intent.intent === 'attendance_summary' && e.threshold)) {
    const thresh = Number(e.threshold?.value ?? 75);
    const opLabel = e.threshold?.op === '>=' ? 'at or above' : 'below';
    onProgress('executing', { message: `Checking students with attendance ${opLabel} ${thresh}%...`, databasesUsed: ['academic', 'attendance'] });
    const plan = buildPlanFromIntent(intent);
    const { queryLogs, combinedRows } = await executeQueryPlan(plan);
    const sorted = [...combinedRows].sort((a, b) => Number(a.attendance_percentage) - Number(b.attendance_percentage));
    const sample = sorted.slice(0, 6).map((r) => `- **${r.student_name}** (${r.class_name} ${r.section_name}) · **${r.attendance_percentage}%** (${r.present_sessions}/${r.total_sessions} sessions)`).join('\n');
    const tail = sorted.length > 6 ? `\n\nExpand the table below to view all **${sorted.length}** students.` : '';
    const gradeLabel = e.gradeNumber ? ` in **Grade ${e.gradeNumber}**` : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      queries: queryLogs,
      rows: sorted,
      showTable: sorted.length > 0,
      chart: { type: 'bar', title: `Students with Attendance ${opLabel} ${thresh}%`, xKey: 'student_name', yKeys: ['attendance_percentage'] },
      answer: sorted.length
        ? `There are **${sorted.length}** students${gradeLabel} with attendance ${opLabel} **${thresh}%**${e.threshold?.op === '>=' ? '' : ' who may need follow-up'}:\n\n${sample}${tail}`
        : `No students${gradeLabel} were found with attendance ${opLabel} **${thresh}%**.`,
      contextPatch: { lastIntent: intent.intent, lastGradeNumber: e.gradeNumber || null },
    };
  }

  if (intent.intent === 'at_risk_students') {
    const attThresh = Number(e.threshold?.value ?? 75);
    const canFin = canAccessFinance(userRole);
    onProgress('executing', { message: 'Cross-checking academic, attendance, and eligible records...', databasesUsed: canFin ? ['academic', 'finance', 'attendance'] : ['academic', 'attendance'] });
    let plan = buildPlanFromIntent(intent);
    if (!canFin) {
      plan = {
        ...plan,
        databasesUsed: plan.databasesUsed.filter((d) => d !== 'finance'),
        queries: plan.queries.filter((q) => q.db !== 'finance'),
      };
    }
    const { queryLogs, combinedRows } = await executeQueryPlan(plan);
    const rows = applyRoleMasking(combinedRows, userRole);
    const criteriaText = e.subject
      ? `attendance below **${attThresh}%** and an average below **40** in **${e.subject}**`
      : `attendance below **${attThresh}%** and at least one examination mark below **40**`;
    const sample = rows.slice(0, 6).map((r) => `- **${r.student_name}** (${r.class_name} ${r.section_name}) · attendance **${r.attendance_percentage}%**, avg **${r.average_marks}%**${r.lowest_mark !== undefined ? ` (lowest **${r.lowest_mark}**)` : ''}${canFin && r.balance_due !== undefined ? `, fee due **${formatMoney(r.balance_due)}**` : ''}`).join('\n');
    const tail = rows.length > 6 ? `\n\nExpand the table below to view all **${rows.length}** students who may need academic and attendance support.` : '';
    return {
      databasesUsed: plan.databasesUsed,
      queries: queryLogs,
      rows,
      showTable: rows.length > 0,
      chart: { type: 'bar', title: 'Students Needing Academic & Attendance Support', xKey: 'student_name', yKeys: ['average_marks', 'attendance_percentage'] },
      answer: rows.length
        ? `I found **${rows.length}** students with ${criteriaText}${canFin ? ' (and pending/overdue fees)' : ''}:\n\n${sample}${tail}`
        : `No students matched both ${criteriaText}.`,
      contextPatch: { lastIntent: intent.intent },
    };
  }

  if (intent.intent === 'faculty_salary' && e.onlyDue) {
    onProgress('executing', { message: 'Checking pending, partial, and overdue faculty salaries...', databasesUsed: ['finance', 'academic'] });
    const monthCond = e.month ? ` AND salary_month = '${e.month}'` : '';
    const [salRows, teacherRows] = await Promise.all([
      executeQuery('finance', `SELECT salary_id, teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status, payment_date FROM faculty_salaries WHERE payment_status IN ('Pending', 'Partial', 'Overdue')${monthCond} ORDER BY salary_month ASC, salary_due DESC, teacher_id ASC`),
      executeQuery('academic', 'SELECT teacher_id, teacher_name, qualification FROM teachers ORDER BY teacher_id ASC'),
    ]);
    const tMap = new Map(teacherRows.map((t) => [Number(t.teacher_id), t]));
    const rows = salRows.map((s) => ({
      teacher_id: s.teacher_id,
      teacher_name: tMap.get(Number(s.teacher_id))?.teacher_name || `Teacher #${s.teacher_id}`,
      salary_month: s.salary_month,
      net_salary: Number(s.net_salary),
      paid_amount: Number(s.paid_amount),
      salary_due: Number(s.salary_due),
      payment_status: s.payment_status,
    }));
    const uniqueTeachers = new Set(rows.map((r) => r.teacher_id)).size;
    const totalDue = rows.reduce((sum, r) => sum + r.salary_due, 0);
    const lines = rows.slice(0, 10).map((r) => `- **${r.teacher_name}** · ${r.salary_month}: **${formatMoney(r.salary_due)}** due (${r.payment_status})`);
    return {
      databasesUsed: ['finance', 'academic'],
      joinKey: 'teacher_id',
      rows,
      showTable: rows.length > 0,
      chart: { type: 'bar', title: 'Unpaid Faculty Salaries', xKey: 'teacher_name', yKeys: ['paid_amount', 'salary_due'] },
      answer: rows.length
        ? `There are **${rows.length}** unpaid salary records across **${uniqueTeachers}** teachers totaling **${formatMoney(totalDue)}** due (Pending, Partial, and Overdue):\n\n${lines.join('\n')}`
        : 'All faculty salary records are marked as paid.',
      contextPatch: { lastIntent: intent.intent },
    };
  }

  if (intent.intent === 'student_attendance' && e.student) {
    onProgress('executing', { message: `Checking attendance for ${e.student.student_name}...`, databasesUsed: ['academic', 'attendance'] });
    const plan = buildPlanFromIntent(intent);
    const { queryLogs, combinedRows } = await executeQueryPlan(plan);
    const r = combinedRows[0];
    if (!r) {
      return {
        databasesUsed: ['academic', 'attendance'],
        queries: queryLogs,
        rows: [],
        showTable: false,
        chart: { type: 'none' },
        answer: `No attendance records were found for **${e.student.student_name}**.`,
        contextPatch: { lastIntent: intent.intent, lastEntity: { type: 'student', record: e.student }, lastNotFoundName: null },
      };
    }
    const absentText = r.absent_sessions !== undefined ? ` with **${r.absent_sessions}** absence${Number(r.absent_sessions) === 1 ? '' : 's'}` : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      queries: queryLogs,
      rows: [r],
      showTable: false,
      chart: { type: 'none' },
      answer: `**${r.student_name}** (${r.class_name} ${r.section_name}) has **${r.attendance_percentage}%** recorded attendance (${r.present_sessions} present out of ${r.total_sessions} sessions${absentText}).`,
      contextPatch: { lastIntent: intent.intent, lastEntity: { type: 'student', record: e.student }, lastNotFoundName: null },
    };
  }

  return null;
}

export async function processNaturalLanguageQuery(question, onProgress = () => {}, history = [], userContext = {}, sessionId = null) {
  const startedAt = Date.now();
  const userRole = userContext.role || 'admin';
  const userEmail = userContext.email || null;

  // Stage 0: English-only & prompt-injection guardrails
  const langCheck = checkEnglishOnly(question);
  if (!langCheck.allowed) {
    await recordAuditEvent({ userEmail, role: userRole, question, status: 'blocked_language', blockedReason: langCheck.message, durationMs: Date.now() - startedAt });
    return { question, mode: 'language-restricted', intentCategory: 'restricted', responseMode: 'restricted', responseSource: 'language-guard', toolExecuted: false, databaseExecuted: false, restricted: true, requiredDomains: [], accessedDomains: [], databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: langCheck.message };
  }

  const injectionCheck = checkPromptInjection(question);
  if (!injectionCheck.allowed) {
    await recordAuditEvent({ userEmail, role: userRole, question, status: 'blocked_injection', blockedReason: injectionCheck.message, durationMs: Date.now() - startedAt });
    return { question, mode: 'restricted', intentCategory: 'restricted', responseMode: 'restricted', responseSource: 'security-guard', toolExecuted: false, databaseExecuted: false, restricted: true, requiredDomains: [], accessedDomains: [], databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: injectionCheck.message };
  }

  // Stage 0b: Pure greetings & capabilities
  const conversationalReply = getConversationalReply(question);
  if (conversationalReply) {
    return { question, mode: 'conversational', intentCategory: 'conversational', responseMode: 'conversational', responseSource: 'conversational-engine', toolExecuted: false, databaseExecuted: false, restricted: false, requiredDomains: [], accessedDomains: [], databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: conversationalReply };
  }

  // Stage 0c: Invalid calendar dates
  const invalidDateMsg = checkInvalidDateInText(question);
  if (invalidDateMsg) {
    return { question, mode: 'clarification', intentCategory: 'clarification', responseMode: 'clarification', responseSource: 'date-validator', toolExecuted: false, databaseExecuted: false, restricted: false, requiredDomains: [], accessedDomains: [], databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: invalidDateMsg };
  }

  // Stage 0d: Controlled Agent Workflow (Intent -> Context -> Domain Gate -> Tools -> Verify -> Respond)
  if (!isDemoMode('academic')) {
    const preContext = getConversationContext(userEmail, sessionId);
    const preDirectory = await getPersonDirectory();
    const fallbackIntent = detectIntent(question, history, preDirectory, preContext);

    const hasActiveContext = Boolean(
      preContext?.lastDomain ||
        preContext?.lastStudentIds?.length ||
        preContext?.lastEntity ||
        preContext?.lastDate ||
        preContext?.lastGradeNumber ||
        history.some((m) => hasDbKeywordInText(m.content || '') || /\d{4}-\d{2}-\d{2}/.test(m.content || ''))
    );
    const isContextFollowUp =
      hasActiveContext &&
      /\b(them|those|these|their|they|he|she|his|her|him|names?|compare|explain|why|last\s+month|november|december|only\s+grade|both\s+days|worse|that|this|improve)\b/i.test(question);
    let isSchoolDomain =
      fallbackIntent.intent !== 'general_school_query' ||
      hasDbKeywordInText(fallbackIntent.normalizedQuestion || question) ||
      isContextFollowUp;

    let semanticInDomain = false;
    if (!isSchoolDomain && isGeminiConfigured()) {
      const semanticCheck = await classifySchoolDomainWithGemini({ question, history });
      if (semanticCheck.inDomain) {
        isSchoolDomain = true;
        semanticInDomain = true;
      }
    }

    if (!isSchoolDomain) {
      const durationMs = Date.now() - startedAt;
      await recordAuditEvent({ userEmail, role: userRole, question, status: 'out_of_domain', blockedReason: STRICT_OUT_OF_DOMAIN_MESSAGE, durationMs });
      return {
        question,
        mode: 'out-of-domain',
        intentCategory: 'out-of-domain',
        responseMode: 'out-of-domain',
        responseSource: 'domain-gate',
        toolExecuted: false,
        databaseExecuted: false,
        restricted: false,
        requiredDomains: [],
        accessedDomains: [],
        databasesUsed: [],
        joinKey: null,
        queries: [],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        showTable: false,
        answer: STRICT_OUT_OF_DOMAIN_MESSAGE,
      };
    }

    try {
      const agentResult = await runLangGraphAgent({
        question,
        history,
        userEmail,
        userRole,
        sessionId,
        directory: preDirectory,
        hasDbKeyword: hasDbKeywordInText(fallbackIntent.normalizedQuestion || question) || semanticInDomain,
        fallbackIntent,
        onProgress,
      });
      if (agentResult) {
        const payload = {
          question,
          intent: fallbackIntent.intent || 'agent_workflow',
          ...agentResult,
          queries: [], // Phase 8: do not expose raw SQL to end users
        };
        const durationMs = Date.now() - startedAt;
        recordQueryTrace({ question, mode: payload.mode, cached: false, databasesUsed: payload.databasesUsed, rowCount: payload.rowCount, durationMs });
        await recordAuditEvent({
          userEmail,
          role: userRole,
          question,
          databasesUsed: payload.databasesUsed,
          rowCount: payload.rowCount,
          durationMs,
          status: payload.restricted ? 'forbidden_rbac' : `${payload.intentCategory || 'ok'}:${payload.responseSource || 'agent'}`,
        });
        return payload;
      }
    } catch (agentErr) {
      console.warn('[EduMind AI] Agent orchestrator fallback triggered:', agentErr.message);
    }
  }

  // Stage 1: Fallback Structured Intent Detection & Isolated Session Context Resolution
  const sessionContext = getConversationContext(userEmail, sessionId);
  const directory = await getPersonDirectory();
  const intent = detectIntent(question, history, directory, sessionContext);

  if (intent.intent === 'clarification_needed') {
    return { question, intent: intent.intent, mode: 'clarification', databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: intent.clarificationQuestion };
  }

  if (intent.intent === 'person_not_found') {
    updateConversationContext(userEmail, sessionId, { lastEntity: null, lastNotFoundName: intent.targetName, lastIntent: intent.intent });
    return { question, intent: intent.intent, mode: 'not-found', databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: intent.notFoundMessage };
  }

  const inScope =
    intent.intent !== 'general_school_query' ||
    hasDbKeywordInText(intent.normalizedQuestion) ||
    (isDemoMode('academic') && hasMatchingRecordInDatabase(intent.normalizedQuestion)) ||
    (/\b(them|those|these|their|they|he|she|his|her|more|details|list|show|filter|sort|who|that day|that date|everyone)\b/i.test(question) &&
      history.some((m) => hasDbKeywordInText(m.content || '') || /\d{4}-\d{2}-\d{2}/.test(m.content || '')));

  if (!inScope) {
    await recordAuditEvent({ userEmail, role: userRole, question, status: 'restricted', blockedReason: OUT_OF_SCOPE_MESSAGE, durationMs: Date.now() - startedAt });
    return { question, mode: 'restricted', restricted: true, databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: OUT_OF_SCOPE_MESSAGE };
  }

  // Stage 1b: RBAC permission guard BEFORE touching confidential financial DB records
  if (FINANCE_ONLY_INTENTS.has(intent.intent) && !canAccessFinance(userRole)) {
    await recordAuditEvent({ userEmail, role: userRole, question, status: 'forbidden_rbac', blockedReason: FINANCE_FORBIDDEN_MESSAGE, durationMs: Date.now() - startedAt });
    return { question, intent: intent.intent, mode: 'forbidden', restricted: true, databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: FINANCE_FORBIDDEN_MESSAGE };
  }

  // Demo-mode shortcut (Vercel without cloud DB URLs)
  if ((!isGeminiConfigured() && !openaiClient && isDemoMode('academic')) || (isDemoMode('academic') && intent.intent === 'student_count')) {
    const localResult = answerWithLocalEngine(intent.normalizedQuestion, history);
    return { question, intent: intent.intent, mode: 'local-engine', intentCategory: 'school-data', responseMode: 'school-data', responseSource: 'demo-engine', toolExecuted: false, databaseExecuted: false, restricted: false, joinKey: null, queries: [], ...localResult };
  }

  // Stage 1c: Verified service-backed intelligence modules (exact math, ties, holidays, RBAC)
  const isServiceIntent =
    intent.intent === 'ordinal_rank' ||
    (intent.intent === 'top_students' && !intent.entities?.examRef) ||
    intent.intent === 'exam_comparison' ||
    intent.intent === 'student_compare' ||
    intent.intent === 'daily_attendance_check' ||
    intent.intent === 'present_students' ||
    intent.intent === 'timetable_lookup' ||
    intent.intent === 'monthly_fee_collection' ||
    intent.intent === 'low_attendance' ||
    (intent.intent === 'attendance_summary' && Boolean(intent.entities?.threshold || intent.entities?.direction)) ||
    intent.intent === 'at_risk_students' ||
    (intent.intent === 'faculty_salary' && Boolean(intent.entities?.onlyDue)) ||
    (intent.intent === 'student_attendance' && Boolean(intent.entities?.student));

  if (isServiceIntent && !isDemoMode('academic')) {
    const serviceResult = await runVerifiedServiceIntent(intent, question, userRole, onProgress);
    if (serviceResult) {
      if (serviceResult.contextPatch) {
        updateConversationContext(userEmail, sessionId, serviceResult.contextPatch);
      }
      const responsePayload = {
        question,
        intent: intent.intent,
        mode: 'service-verified',
        databasesUsed: serviceResult.databasesUsed,
        joinKey: serviceResult.joinKey ?? (serviceResult.databasesUsed.length > 1 ? 'student_id' : null),
        queries: serviceResult.queries || [],
        rowCount: serviceResult.rows.length,
        data: serviceResult.rows,
        chart: serviceResult.chart,
        showTable: serviceResult.showTable,
        answer: serviceResult.answer,
      };
      const durationMs = Date.now() - startedAt;
      recordQueryTrace({ question, mode: responsePayload.mode, cached: false, databasesUsed: responsePayload.databasesUsed, rowCount: responsePayload.rowCount, durationMs });
      await recordAuditEvent({ userEmail, role: userRole, question, databasesUsed: responsePayload.databasesUsed, rowCount: responsePayload.rowCount, durationMs, status: 'ok' });
      return responsePayload;
    }
  }

  // Stage 2: Role-scoped cache check
  const cacheKey = `${userRole}::${intent.normalizedQuestion}`;
  if (!history.length) {
    const cached = getCachedQueryResult(cacheKey);
    if (cached) {
      updateConversationContext(userEmail, sessionId, extractContextPatch(intent, cached.data || []));
      const durationMs = Date.now() - startedAt;
      recordQueryTrace({ question, mode: cached.mode, cached: true, rowCount: cached.rowCount, durationMs });
      await recordAuditEvent({ userEmail, role: userRole, question, databasesUsed: cached.databasesUsed || [], rowCount: cached.rowCount || 0, durationMs, status: 'cached' });
      return { ...cached, cached: true };
    }
  }

  onProgress('planning', { message: 'Understanding your question...' });
  let { plan, mode } = await generatePlan(intent, history);

  if (plan?.outOfScope || !plan?.queries?.length) {
    if (intent.intent !== 'general_school_query' || hasDbKeywordInText(intent.normalizedQuestion)) {
      plan = buildPlanFromIntent(intent);
      mode = 'local-fallback';
    } else {
      await recordAuditEvent({ userEmail, role: userRole, question, status: 'restricted', blockedReason: OUT_OF_SCOPE_MESSAGE, durationMs: Date.now() - startedAt });
      return { question, mode: 'restricted', restricted: true, databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: OUT_OF_SCOPE_MESSAGE };
    }
  }

  // Secondary RBAC check on LLM-generated plan targeting finance DB
  const targetsFinance = (plan.queries || []).some((q) => q.db === 'finance');
  const onlyFinance = targetsFinance && (plan.queries || []).every((q) => q.db === 'finance');
  if (onlyFinance && !canAccessFinance(userRole)) {
    await recordAuditEvent({ userEmail, role: userRole, question, status: 'forbidden_rbac', blockedReason: FINANCE_FORBIDDEN_MESSAGE, durationMs: Date.now() - startedAt });
    return { question, intent: intent.intent, mode: 'forbidden', restricted: true, databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: FINANCE_FORBIDDEN_MESSAGE };
  }
  if (targetsFinance && !canAccessFinance(userRole)) {
    plan = {
      ...plan,
      databasesUsed: (plan.databasesUsed || []).filter((d) => d !== 'finance'),
      queries: (plan.queries || []).filter((q) => q.db !== 'finance'),
    };
  }

  onProgress('executing', {
    message: `Checking ${(plan.databasesUsed || []).join(', ')} records...`,
    databasesUsed: plan.databasesUsed || [],
  });

  // Stage 2b: Safe SQL validation, execution, and self-correction retry
  let activePlan = plan;
  let queryLogs;
  let combinedRows;
  try {
    ({ queryLogs, combinedRows } = await executeQueryPlan(activePlan));
  } catch (execErr) {
    if (mode === 'gemini' || mode === 'openai') {
      onProgress('planning', { message: 'Refining query and retrying...' });
      const repaired = await selfCorrectPlan(intent.normalizedQuestion, activePlan, execErr.message);
      try {
        activePlan = repaired?.queries?.length ? repaired : buildPlanFromIntent(intent);
        if (!repaired?.queries?.length) mode = 'local-fallback';
        if (!canAccessFinance(userRole)) {
          activePlan = {
            ...activePlan,
            databasesUsed: (activePlan.databasesUsed || []).filter((d) => d !== 'finance'),
            queries: (activePlan.queries || []).filter((q) => q.db !== 'finance'),
          };
          if (!activePlan.queries.length) {
            await recordAuditEvent({ userEmail, role: userRole, question, status: 'forbidden_rbac', blockedReason: FINANCE_FORBIDDEN_MESSAGE, durationMs: Date.now() - startedAt });
            return { question, intent: intent.intent, mode: 'forbidden', restricted: true, databasesUsed: [], joinKey: null, queries: [], rowCount: 0, data: [], chart: { type: 'none' }, showTable: false, answer: FINANCE_FORBIDDEN_MESSAGE };
          }
        }
        ({ queryLogs, combinedRows } = await executeQueryPlan(activePlan));
      } catch {
        activePlan = buildPlanFromIntent(intent);
        if (!canAccessFinance(userRole)) {
          activePlan = {
            ...activePlan,
            databasesUsed: (activePlan.databasesUsed || []).filter((d) => d !== 'finance'),
            queries: (activePlan.queries || []).filter((q) => q.db !== 'finance'),
          };
        }
        mode = 'local-fallback';
        ({ queryLogs, combinedRows } = await executeQueryPlan(activePlan));
      }
    } else {
      throw execErr;
    }
  }

  // Stage 2c: Role-based masking & context update
  const maskedRows = applyRoleMasking(combinedRows, userRole);
  updateConversationContext(userEmail, sessionId, extractContextPatch(intent, maskedRows));

  // Stage 3: Natural Response Generation
  onProgress('synthesizing', { message: 'Preparing your answer...', rowCount: maskedRows.length });
  let answer;
  if (!maskedRows.length) {
    const dateExplanation = await getDateZeroRowExplanation(intent.normalizedQuestion, queryLogs);
    answer = dateExplanation || "I couldn't find any matching entries for that right now.";
  } else {
    answer = await generateAssistantResponse({
      intent,
      question,
      rows: maskedRows,
      mode,
      openaiClient,
      activeModel,
      onProgress,
    });
  }

  const showTable =
    maskedRows.length > 1 ||
    (maskedRows.length === 1 && Object.keys(maskedRows[0] || {}).length > 3);

  const responsePayload = {
    question,
    intent: intent.intent,
    mode,
    databasesUsed: activePlan.databasesUsed || queryLogs.map((q) => q.db),
    joinKey: activePlan.joinKey || null,
    queries: queryLogs,
    rowCount: maskedRows.length,
    data: maskedRows,
    chart: activePlan.chartSuggestion || { type: 'none' },
    showTable,
    answer,
  };

  if (!history.length) {
    setCachedQueryResult(cacheKey, responsePayload);
  }
  const durationMs = Date.now() - startedAt;
  recordQueryTrace({ question, mode, cached: false, databasesUsed: responsePayload.databasesUsed, rowCount: responsePayload.rowCount, durationMs });
  await recordAuditEvent({ userEmail, role: userRole, question, databasesUsed: responsePayload.databasesUsed, rowCount: responsePayload.rowCount, durationMs, status: 'ok' });

  return responsePayload;
}
