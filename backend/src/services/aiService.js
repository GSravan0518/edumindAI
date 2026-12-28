import OpenAI from 'openai';
import { env } from '../config/env.js';
import { executeQuery, isDemoMode } from '../config/databases.js';
import { getSchemaPromptText } from './schemaRegistry.js';
import { executeQueryPlan } from './queryOrchestrator.js';
import { answerWithLocalEngine, hasMatchingRecordInDatabase } from './localChatEngine.js';

const hasRealOpenAiKey =
  Boolean(env.OPENAI_API_KEY) && !env.OPENAI_API_KEY.includes('your-openai-api-key');
const openaiClient = hasRealOpenAiKey ? new OpenAI({ apiKey: env.OPENAI_API_KEY }) : null;

const GREETING_RE = /^(hi|hello|hey|good\s+(morning|afternoon|evening)|howdy|greetings|thanks|thank\s+you|thx|ok|okay|bye|goodbye|hi\s+buddy|hey\s+buddy|how\s+are\s+you)[!.,\s?]*$/i;
const SMALLTALK_RE = /\b(hi|hello|hey)\b.*\b(how\s+are\s+you|buddy|there)\b|^\s*(how\s+are\s+you|what'?s\s+up|sup)\b/i;
const CAPABILITY_RE = /\b(what\s+can\s+you\s+do|what\s+can\s+you\s+help|how\s+can\s+you\s+help|what\s+do\s+you\s+do|who\s+are\s+you|your\s+capabilities|help\s+me)\b/i;

const DB_KEYWORDS = [
  'student', 'students', 'pupil', 'admission', 'admitted', 'joined', 'joining', 'join', 'enroll', 'enrolled', 'parent', 'guardian', 'contact', 'phone', 'mobile', 'email', 'dob', 'birth',
  'teacher', 'teachers', 'faculty', 'staff', 'teaches', 'qualification',
  'class', 'classes', 'grade', 'section', 'sections', 'male', 'female', 'boy', 'boys', 'girl', 'girls',
  'subject', 'subjects', 'math', 'mathematics', 'science', 'english', 'history', 'computer',
  'exam', 'exams', 'mark', 'marks', 'score', 'scores', 'scored', 'average', 'top', 'topper', 'first', '1st', 'lowest', 'highest', 'best', 'worst',
  'fee', 'fees', 'payment', 'payments', 'paid', 'pending', 'overdue', 'unpaid', 'due', 'dues', 'balance', 'discount', 'discounts', 'tuition', 'revenue', 'collection', 'billed',
  'salary', 'salaries', 'payroll', 'allotted', 'alloted', 'taken',
  'attendance', 'absent', 'abesent', 'present', 'late', 'excused', 'session', 'sessions', 'leave', 'leaves',
  'risk', 'critical', 'alert', 'alerts', 'database', 'databases', 'school',
  'aarav', 'ananya', 'vivaan', 'diya', 'ishaan', 'saanvi', 'rohan', 'myra', 'aditya', 'kavya', 'arnav', 'kabir', 'meera', 'devansh', 'riya', 'siddharth', 'tara', 'karan', 'nisha', 'pranav', 'arjun', 'priya', 'vikram', 'sunita', 'karthik', 'neha', 'rahul',
];

function getConversationalReply(question) {
  const q = question.trim().toLowerCase();
  if (CAPABILITY_RE.test(q)) {
    return "I'm **EduMind AI**, your school assistant. I can help you look up:\n\n- **Students & Academics**: profiles, admission numbers, exam marks, and class toppers\n- **Attendance**: daily absentees, attendance percentages, and leave requests\n- **Finance**: student fee balances, payments, and discounts\n- **Faculty**: teacher subjects, allotted vs. taken sessions, and salary status\n\nJust ask me a question in plain English!";
  }
  if (GREETING_RE.test(q) || SMALLTALK_RE.test(q)) {
    if (q.includes('thank')) return "You're welcome! Let me know if you need anything else.";
    if (q.includes('bye')) return 'Goodbye! Have a great day.';
    if (q.includes('how are you')) return "I'm doing great, thanks for asking! How can I help you with school records today?";
    return 'Hi there! How can I help you with your school records today?';
  }
  return null;
}

const OUT_OF_SCOPE_MESSAGE = "Sorry, I can't have access for that data.";

async function isDatabaseRelatedQuestion(question, history = []) {
  const q = question.toLowerCase();
  if (DB_KEYWORDS.some((kw) => q.includes(kw))) return true;
  if (isDemoMode('academic') && hasMatchingRecordInDatabase(q)) return true;
  if (await resolveTargetPerson(question, history)) return true;

  // Allow short conversational follow-ups if the previous turn was a database query
  const isFollowUp = /\b(them|those|these|their|they|he|she|his|her|more|details|list|show|filter|sort|who|that day|that date|everyone)\b/i.test(q);
  if (isFollowUp && history.some((m) => m.role === 'user' && DB_KEYWORDS.some((kw) => m.content.toLowerCase().includes(kw)))) {
    return true;
  }
  return false;
}

const PLANNER_SYSTEM_PROMPT = `You are EduMind AI, an expert multi-database SQL architect for a school management system.
You are STRICTLY restricted to the three school databases below. If the user asks anything unrelated to these school databases (general knowledge, weather, coding, trivia, etc.), you MUST return {"outOfScope": true, "queries": []}.

You have access to THREE independent relational databases. You CANNOT write cross-database SQL JOINs directly because they live on separate database servers. Instead, you must generate separate read-only SELECT queries for each needed database and specify a shared joinKey (usually "student_id", "teacher_id", or "class_id") so the backend can combine the results.

${getSchemaPromptText()}

CRITICAL RULES:
1. STRICT DOMAIN RESTRICTION: Only answer questions that can be answered from the 3 school databases above. For anything else, return {"outOfScope": true, "queries": []}.
2. Generate ONLY valid, read-only SELECT queries (no INSERT, UPDATE, DELETE, DROP, comments, or semicolons).
3. Use PostgreSQL syntax for "academic" and "attendance" (e.g., ROUND(x::numeric, 2), ILIKE, COALESCE).
4. Use MySQL syntax for "finance" (e.g., ROUND(x, 2), LIKE, COALESCE).
5. Whenever combining results across multiple databases, EVERY query in "queries" MUST select the shared "joinKey" column (e.g., student_id) with the exact same column alias.
6. Use "joinType": "inner" when the user asks for records matching conditions across multiple databases (e.g., "attendance below 75% AND pending fees AND marks below 40"). Use "joinType": "left" when enriching a primary list with optional data.
7. Return ONLY a JSON object matching this exact schema:
{
  "outOfScope": false,
  "databasesUsed": ["academic", "finance", "attendance"],
  "joinKey": "student_id" | "teacher_id" | "class_id" | null,
  "joinType": "inner" | "left",
  "queries": [
    { "db": "academic" | "finance" | "attendance", "purpose": "short description", "sql": "SELECT ..." }
  ],
  "chartSuggestion": {
    "type": "bar" | "line" | "pie" | "none",
    "title": "Chart title",
    "xKey": "column_name_for_x_axis",
    "yKeys": ["numeric_column_1"]
  }
}`;

const MONTHS = {
  january: '01', jan: '01',
  february: '02', feb: '02',
  march: '03', mar: '03',
  april: '04', apr: '04',
  may: '05',
  june: '06', jun: '06',
  july: '07', jul: '07',
  august: '08', aug: '08',
  september: '09', sep: '09', sept: '09',
  october: '10', oct: '10',
  november: '11', nov: '11',
  december: '12', dec: '12',
};

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

function formatLocalIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const MONTH_NAMES_FULL = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function validateCalendarYmd(year, month, day) {
  if (month < 1 || month > 12) {
    return { valid: false, error: `Month ${month} is not a valid calendar month. Please share a valid date.` };
  }
  const maxDays = new Date(year, month, 0).getDate();
  if (day < 1 || day > maxDays) {
    return {
      valid: false,
      error: `${MONTH_NAMES_FULL[month]} ${day}, ${year} is not a valid calendar date (${MONTH_NAMES_FULL[month]} ${year} only has ${maxDays} days). Could you please clarify which date you'd like me to check?`,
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

function extractIsoDate(question) {
  const iso = question.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];

  // e.g. "may 4th 2026" or "may 4, 2026"
  const mdy = question.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (mdy && MONTHS[mdy[1].toLowerCase()]) {
    return `${mdy[3]}-${MONTHS[mdy[1].toLowerCase()]}-${mdy[2].padStart(2, '0')}`;
  }

  // e.g. "4th may 2026" or "4 may 2026"
  const dmy = question.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+),?\s+(\d{4})\b/i);
  if (dmy && MONTHS[dmy[2].toLowerCase()]) {
    return `${dmy[3]}-${MONTHS[dmy[2].toLowerCase()]}-${dmy[1].padStart(2, '0')}`;
  }

  const now = new Date();
  if (/\btoday\b/i.test(question)) {
    return formatLocalIsoDate(now);
  }
  if (/\byesterday\b/i.test(question)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return formatLocalIsoDate(d);
  }

  const wdMatch = question.match(/\b(?:last\s+)?(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat)\b/i);
  if (wdMatch) {
    const targetDay = WEEKDAYS[wdMatch[1].toLowerCase()];
    const diff = (now.getDay() - targetDay + 7) % 7 || 7;
    const d = new Date(now);
    d.setDate(d.getDate() - diff);
    return formatLocalIsoDate(d);
  }
  return null;
}

function extractGradeNumber(question) {
  const m1 = question.match(/\b(?:grade|class)\s+(\d{1,2})\b/i);
  if (m1) return m1[1];
  const m2 = question.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:grade|class)\b/i);
  if (m2) return m2[1];
  return null;
}

const SUBJECT_KEYWORDS = [
  ['computer science', 'Computer Science'],
  ['mathematics', 'Mathematics'],
  ['math', 'Mathematics'],
  ['physics', 'Physics'],
  ['chemistry', 'Chemistry'],
  ['english', 'English'],
  ['history', 'History'],
];

function extractSubjectName(question) {
  const q = question.toLowerCase();
  const match = SUBJECT_KEYWORDS.find(([kw]) => new RegExp(`\\b${kw}\\b`, 'i').test(q));
  return match ? match[1] : null;
}

let cachedStudents = { at: 0, rows: [] };
let cachedTeachers = { at: 0, rows: [] };

async function getAllStudentNames() {
  const now = Date.now();
  if (now - cachedStudents.at < 60_000 && cachedStudents.rows.length) {
    return cachedStudents.rows;
  }
  try {
    const rows = await executeQuery('academic', 'SELECT student_id, student_name FROM students ORDER BY student_id ASC');
    cachedStudents = { at: now, rows };
    return rows;
  } catch {
    return [];
  }
}

async function getAllTeacherNames() {
  const now = Date.now();
  if (now - cachedTeachers.at < 60_000 && cachedTeachers.rows.length) {
    return cachedTeachers.rows;
  }
  try {
    const rows = await executeQuery('academic', 'SELECT teacher_id, teacher_name FROM teachers ORDER BY teacher_id ASC');
    cachedTeachers = { at: now, rows };
    return rows;
  } catch {
    return [];
  }
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

const STOP_WORDS = new Set([
  'admission', 'number', 'no', 'id', 'of', 'for', 'about', 'what', 'is', 'the', 'a', 'an',
  'find', 'show', 'get', 'tell', 'me', 'give', 'student', 'students', 'teacher', 'teachers',
  'fees', 'fee', 'status', 'balance', 'pending', 'marks', 'mark', 'score', 'scores', 'exam',
  'attendance', 'absent', 'details', 'detail', 'profile', 'parent', 'contact', 'phone',
  'email', 'grade', 'class', 'who', 'has', 'have', 'with', 'in', 'on', 'from', 'to', 'how',
  'much', 'many', 'list', 'dr', 'mr', 'mrs', 'ms', 'prof',
]);

function scorePersonMatch(tokens, fullName) {
  const nameParts = fullName
    .toLowerCase()
    .replace(/\b(dr|mr|mrs|ms|prof)\.?\b/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let score = 0;
  for (const tok of tokens) {
    for (const part of nameParts) {
      if (part === tok) {
        score += 2.0;
      } else {
        const dist = levenshtein(tok, part);
        const maxLen = Math.max(tok.length, part.length);
        const sim = 1 - dist / maxLen;
        if (sim >= 0.65) score += sim;
      }
    }
  }
  return score;
}

async function resolveTargetPerson(question, history = []) {
  const [students, teachers] = await Promise.all([getAllStudentNames(), getAllTeacherNames()]);

  const findInText = (text) => {
    const clean = text.toLowerCase().replace(/[^a-z\s]/g, ' ');
    const tokens = clean.split(/\s+/).filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
    if (!tokens.length) return null;

    let bestTeacher = null;
    let bestTeacherScore = 0;
    for (const t of teachers) {
      const s = scorePersonMatch(tokens, t.teacher_name);
      if (s > bestTeacherScore) {
        bestTeacherScore = s;
        bestTeacher = t;
      }
    }

    let bestStudent = null;
    let bestStudentScore = 0;
    for (const st of students) {
      const s = scorePersonMatch(tokens, st.student_name);
      if (s > bestStudentScore) {
        bestStudentScore = s;
        bestStudent = st;
      }
    }

    const threshold = tokens.length >= 2 ? 1.3 : 0.85;
    if (bestTeacherScore >= threshold && bestTeacherScore >= bestStudentScore) {
      return { type: 'teacher', record: bestTeacher };
    }
    if (bestStudentScore >= threshold) {
      return { type: 'student', record: bestStudent };
    }
    return null;
  };

  const direct = findInText(question);
  if (direct) return direct;

  const isFollowUp = /\b(his|her|their|he|she|they|him|them|more|details|fees|marks|attendance)\b/i.test(question);
  if (isFollowUp) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const prev = findInText(history[i].content || '');
      if (prev) return prev;
    }
  }
  return null;
}

/**
 * Deterministic fallback planner when OPENAI_API_KEY is not configured,
 * supporting core single-DB and cross-DB school queries out of the box.
 */
async function buildFallbackPlan(question, history = []) {
  const q = question.toLowerCase();
  const targetPerson = await resolveTargetPerson(question, history);

  // 0a. Specific teacher lookup (profile, salary, or attendance/sessions)
  if (targetPerson?.type === 'teacher') {
    const t = targetPerson.record;
    if (q.includes('salary') || q.includes('payroll') || q.includes('pay')) {
      return {
        databasesUsed: ['finance', 'academic'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          {
            db: 'finance',
            purpose: `Fetch salary payments and dues for ${t.teacher_name}`,
            sql: `SELECT teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status, payment_date FROM faculty_salaries WHERE teacher_id = ${t.teacher_id} ORDER BY salary_month DESC`,
          },
          {
            db: 'academic',
            purpose: `Fetch teacher profile for ${t.teacher_name}`,
            sql: `SELECT teacher_id, teacher_name, qualification FROM teachers WHERE teacher_id = ${t.teacher_id}`,
          },
        ],
        chartSuggestion: {
          type: 'bar',
          title: `Monthly Salary — ${t.teacher_name}`,
          xKey: 'salary_month',
          yKeys: ['paid_amount', 'salary_due'],
        },
      };
    }

    if (q.includes('attendance') || q.includes('session') || q.includes('taken') || q.includes('allot')) {
      return {
        databasesUsed: ['academic', 'attendance'],
        joinKey: 'teacher_id',
        joinType: 'inner',
        queries: [
          {
            db: 'academic',
            purpose: `Fetch teacher profile for ${t.teacher_name}`,
            sql: `SELECT teacher_id, teacher_name, qualification FROM teachers WHERE teacher_id = ${t.teacher_id}`,
          },
          {
            db: 'attendance',
            purpose: `Fetch attendance and sessions for ${t.teacher_name}`,
            sql: `SELECT teacher_id, COUNT(*) AS days_recorded, SUM(sessions_allotted) AS total_allotted_sessions, SUM(sessions_taken) AS total_sessions_taken, ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted), 0)) * 100, 2) AS session_completion_pct FROM teacher_attendance WHERE teacher_id = ${t.teacher_id} GROUP BY teacher_id`,
          },
        ],
        chartSuggestion: { type: 'none' },
      };
    }

    return {
      databasesUsed: ['academic'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: `Fetch profile and subjects taught by ${t.teacher_name}`,
          sql: `SELECT t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone, COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subject_name, COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught FROM teachers t LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id WHERE t.teacher_id = ${t.teacher_id} GROUP BY t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone`,
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  const targetStudent = targetPerson?.type === 'student' ? targetPerson.record : null;

  // 0b. Specific student lookup (full profile or marks/fees/attendance)
  if (targetStudent) {
    if (q.includes('mark') || q.includes('score') || q.includes('exam') || q.includes('subject')) {
      return {
        databasesUsed: ['academic'],
        joinKey: null,
        joinType: 'inner',
        queries: [
          {
            db: 'academic',
            purpose: `Fetch exam marks for ${targetStudent.student_name}`,
            sql: `SELECT s.student_id, s.student_name, c.class_name, sub.subject_name, e.exam_name, m.marks_obtained, m.maximum_marks FROM marks m JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id JOIN subjects sub ON m.subject_id = sub.subject_id JOIN exams e ON m.exam_id = e.exam_id WHERE s.student_id = ${targetStudent.student_id} ORDER BY e.exam_id ASC, sub.subject_id ASC`,
          },
        ],
        chartSuggestion: {
          type: 'bar',
          title: `Subject Marks — ${targetStudent.student_name}`,
          xKey: 'subject_name',
          yKeys: ['marks_obtained'],
        },
      };
    }

    return {
      databasesUsed: ['academic', 'finance', 'attendance'],
      joinKey: 'student_id',
      joinType: 'left',
      queries: [
        {
          db: 'academic',
          purpose: `Fetch academic profile for ${targetStudent.student_name}`,
          sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, s.parent_name, s.contact_number, s.email, s.admission_date FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id WHERE s.student_id = ${targetStudent.student_id}`,
        },
        {
          db: 'finance',
          purpose: 'Fetch fee balance and payment status',
          sql: `SELECT student_id, SUM(total_fee) AS total_fee, SUM(paid_amount) AS paid_amount, SUM(total_fee - paid_amount) AS balance_due, MAX(payment_status) AS payment_status FROM student_fees WHERE student_id = ${targetStudent.student_id} GROUP BY student_id`,
        },
        {
          db: 'attendance',
          purpose: 'Fetch attendance percentage',
          sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance WHERE student_id = ${targetStudent.student_id} GROUP BY student_id`,
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  // 1. Cross-DB: attendance < threshold, pending/overdue fees, and low marks in Math
  if (
    (q.includes('attendance') && (q.includes('fee') || q.includes('pending'))) ||
    (q.includes('attendance') && (q.includes('math') || q.includes('mark') || q.includes('score')))
  ) {
    const mathThreshold = q.match(/below\s+(\d+)/g)?.[1]?.replace(/\D/g, '') || '40';
    return {
      databasesUsed: ['academic', 'finance', 'attendance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: `Find students averaging below ${mathThreshold} in Mathematics`,
          sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, sub.subject_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS marks_obtained, m.maximum_marks FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id JOIN marks m ON s.student_id = m.student_id JOIN subjects sub ON m.subject_id = sub.subject_id WHERE sub.subject_name ILIKE '%Math%' GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, sub.subject_name, m.maximum_marks HAVING AVG(m.marks_obtained) < ${Number(mathThreshold)}`,
        },
        {
          db: 'finance',
          purpose: 'Find students with pending, partial, or overdue fees',
          sql: `SELECT sf.student_id, sf.total_fee, sf.paid_amount, (sf.total_fee - sf.paid_amount) AS balance_due, sf.payment_status FROM student_fees sf WHERE sf.payment_status IN ('Pending', 'Partial', 'Overdue')`,
        },
        {
          db: 'attendance',
          purpose: 'Find students with attendance percentage below 75%',
          sql: `SELECT sa.student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance sa GROUP BY sa.student_id HAVING (SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 < 75`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: 'At-Risk Students: Math Marks vs Attendance %',
        xKey: 'student_name',
        yKeys: ['marks_obtained', 'attendance_percentage'],
      },
    };
  }

  // 2. Total fee collection vs pending amount by class
  if ((q.includes('fee') || q.includes('collection') || q.includes('revenue')) && q.includes('class')) {
    return {
      databasesUsed: ['academic', 'finance'],
      joinKey: 'class_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch class names',
          sql: 'SELECT class_id, class_name FROM classes ORDER BY class_id ASC',
        },
        {
          db: 'finance',
          purpose: 'Aggregate collected vs pending fees by class',
          sql: 'SELECT fs.class_id, SUM(sf.paid_amount) AS collected_amount, SUM(sf.total_fee - sf.paid_amount) AS pending_amount, SUM(sf.total_fee) AS total_billed FROM student_fees sf JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id GROUP BY fs.class_id ORDER BY fs.class_id ASC',
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: 'Fee Collection vs Pending Amount by Class',
        xKey: 'class_name',
        yKeys: ['collected_amount', 'pending_amount'],
      },
    };
  }

  // 2b. Faculty salary payments & dues
  if (q.includes('salary') || q.includes('salaries') || q.includes('payroll')) {
    const onlyDue = q.includes('due') || q.includes('pending') || q.includes('unpaid') || q.includes('overdue');
    const monthMatch = q.match(/\b(202\d-\d{2})\b/);
    const decMatch = q.includes('december') || q.includes('dec') ? '2026-12' : null;
    const novMatch = q.includes('november') || q.includes('nov') ? '2026-11' : null;
    const targetMonth = monthMatch?.[1] || decMatch || novMatch;

    const conditions = [];
    if (onlyDue) conditions.push(`payment_status IN ('Pending', 'Partial', 'Overdue')`);
    if (targetMonth) conditions.push(`salary_month = '${targetMonth}'`);
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')} ` : '';

    return {
      databasesUsed: ['finance', 'academic'],
      joinKey: 'teacher_id',
      joinType: 'inner',
      queries: [
        {
          db: 'finance',
          purpose: onlyDue ? 'Fetch faculty salary dues and pending payments' : 'Fetch faculty salary payments and dues',
          sql: `SELECT teacher_id, salary_month, net_salary, paid_amount, (net_salary - paid_amount) AS salary_due, payment_status, payment_date FROM faculty_salaries ${whereSql}ORDER BY salary_due DESC, salary_month DESC`,
        },
        {
          db: 'academic',
          purpose: 'Fetch faculty names and qualifications',
          sql: 'SELECT teacher_id, teacher_name, qualification FROM teachers ORDER BY teacher_id ASC',
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: onlyDue ? 'Faculty Salary Dues' : 'Faculty Salary Paid vs Due',
        xKey: 'teacher_name',
        yKeys: ['paid_amount', 'salary_due'],
      },
    };
  }

  // 2c. Faculty / teacher attendance & sessions (taken vs allotted)
  if (
    (q.includes('teacher') || q.includes('faculty') || q.includes('staff')) &&
    (q.includes('attendance') || q.includes('session') || q.includes('taken') || q.includes('allot') || q.includes('absent'))
  ) {
    const isoDate = extractIsoDate(q);
    const dateFilter = isoDate ? `WHERE attendance_date = '${isoDate}' ` : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      joinKey: 'teacher_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch faculty names and qualifications',
          sql: 'SELECT teacher_id, teacher_name, qualification FROM teachers ORDER BY teacher_id ASC',
        },
        {
          db: 'attendance',
          purpose: isoDate ? `Fetch faculty attendance and sessions on ${isoDate}` : 'Aggregate faculty attendance and sessions taken vs allotted',
          sql: `SELECT teacher_id, COUNT(*) AS days_recorded, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS days_present, SUM(sessions_allotted) AS total_allotted_sessions, SUM(sessions_taken) AS total_sessions_taken, ROUND((SUM(sessions_taken)::numeric / NULLIF(SUM(sessions_allotted), 0)) * 100, 2) AS session_completion_pct FROM teacher_attendance ${dateFilter}GROUP BY teacher_id ORDER BY session_completion_pct ASC`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: 'Faculty Sessions: Taken vs Allotted',
        xKey: 'teacher_name',
        yKeys: ['total_sessions_taken', 'total_allotted_sessions'],
      },
    };
  }

  // 3. Pending / overdue / general student fees
  if (q.includes('fee') || q.includes('payment') || q.includes('revenue') || q.includes('discount') || q.includes('balance')) {
    const onlyPending = q.includes('pending') || q.includes('overdue') || q.includes('unpaid') || q.includes('due');
    const whereClause = onlyPending ? `WHERE payment_status IN ('Pending', 'Partial', 'Overdue')` : '';
    const gradeNumber = extractGradeNumber(q);
    const gradeWhere = gradeNumber ? ` WHERE c.class_name ILIKE '%Grade ${gradeNumber}%'` : '';
    return {
      databasesUsed: ['academic', 'finance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch student names and classes',
          sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id${gradeWhere}`,
        },
        {
          db: 'finance',
          purpose: onlyPending ? 'Fetch students with pending or overdue fee balances' : 'Fetch student fee balances and payment status',
          sql: `SELECT student_id, total_fee, paid_amount, (total_fee - paid_amount) AS balance_due, payment_status, due_date FROM student_fees ${whereClause} ORDER BY balance_due DESC`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: onlyPending ? 'Pending & Overdue Fee Balances' : 'Student Fee Breakdown (Total vs Paid)',
        xKey: 'student_name',
        yKeys: onlyPending ? ['balance_due', 'paid_amount'] : ['total_fee', 'paid_amount'],
      },
    };
  }

  // 4. Leave requests
  if (q.includes('leave')) {
    return {
      databasesUsed: ['academic', 'attendance'],
      joinKey: 'student_id',
      joinType: 'left',
      queries: [
        {
          db: 'attendance',
          purpose: 'Fetch recent leave requests',
          sql: 'SELECT leave_id, student_id, teacher_id, applicant_type, start_date, end_date, reason, status FROM leave_requests ORDER BY created_at DESC',
        },
        {
          db: 'academic',
          purpose: 'Fetch student names',
          sql: 'SELECT student_id, student_name FROM students',
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  // 4b. Absent students (with optional date or grade filter)
  if (/\b(absent|abesent|absnt|absence|absences)\b/i.test(q)) {
    const isoDate = extractIsoDate(q);
    const gradeNumber = extractGradeNumber(q);
    const gradeWhere = gradeNumber ? ` WHERE c.class_name ILIKE '%Grade ${gradeNumber}%'` : '';

    const attendanceSql = isoDate
      ? `SELECT sa.student_id, COUNT(*) AS absent_sessions, STRING_AGG(COALESCE(sa.remarks, 'Absent'), ', ') AS remarks FROM student_attendance sa JOIN attendance_sessions s ON sa.session_id = s.session_id WHERE sa.status = 'Absent' AND s.attendance_date = '${isoDate}' GROUP BY sa.student_id ORDER BY absent_sessions DESC`
      : `SELECT sa.student_id, SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END) AS absent_sessions, COUNT(*) AS total_sessions, ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance sa GROUP BY sa.student_id HAVING SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END) > 0 ORDER BY absent_sessions DESC, attendance_percentage ASC`;

    return {
      databasesUsed: ['academic', 'attendance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: gradeNumber ? `Fetch Grade ${gradeNumber} student names and classes` : 'Fetch student names and classes',
          sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id${gradeWhere}`,
        },
        {
          db: 'attendance',
          purpose: isoDate ? `Find students absent on ${isoDate}` : 'Find students with recorded absences',
          sql: attendanceSql,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: isoDate ? `Students Absent on ${isoDate}` : 'Absent Sessions by Student',
        xKey: 'student_name',
        yKeys: ['absent_sessions'],
      },
    };
  }

  // 5. Attendance below threshold or general attendance
  if (q.includes('attendance')) {
    const thresholdMatch = q.match(/(?:below|under|less than|<)\s*(\d+)/);
    const threshold = thresholdMatch ? Number(thresholdMatch[1]) : null;
    const havingClause = threshold !== null
      ? `HAVING (SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 < ${threshold}`
      : '';
    const gradeNumber = extractGradeNumber(q);
    const gradeWhere = gradeNumber ? ` WHERE c.class_name ILIKE '%Grade ${gradeNumber}%'` : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: gradeNumber ? `Fetch Grade ${gradeNumber} student names and classes` : 'Fetch student names and classes',
          sql: `SELECT s.student_id, s.student_name, c.class_name, sec.section_name FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id${gradeWhere}`,
        },
        {
          db: 'attendance',
          purpose: threshold !== null ? `Find students with attendance below ${threshold}%` : 'Calculate attendance percentage per student',
          sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id ${havingClause} ORDER BY attendance_percentage ASC`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: gradeNumber
          ? `Grade ${gradeNumber} Attendance Percentage`
          : threshold !== null
            ? `Students with Attendance Below ${threshold}%`
            : 'Student Attendance Percentage',
        xKey: 'student_name',
        yKeys: ['attendance_percentage'],
      },
    };
  }

  // 6. Teachers & assigned subjects (with optional subject & grade filter)
  if (q.includes('teacher') || q.includes('faculty') || q.includes('teaches')) {
    const subject = extractSubjectName(q);
    const gradeNumber = extractGradeNumber(q);
    const conditions = [];
    if (subject) conditions.push(`sub.subject_name ILIKE '%${subject}%'`);
    if (gradeNumber) conditions.push(`c.class_name ILIKE '%Grade ${gradeNumber}%'`);
    const whereSql = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';

    return {
      databasesUsed: ['academic'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: subject
            ? `Find teachers who teach ${subject}`
            : 'Fetch teachers and their assigned subjects and classes',
          sql: `SELECT t.teacher_id, t.teacher_name, t.qualification, sub.subject_name, COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes_taught FROM teachers t LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id${whereSql} GROUP BY t.teacher_id, t.teacher_name, t.qualification, sub.subject_name ORDER BY t.teacher_id ASC`,
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  // 7. Discounts
  if (q.includes('discount')) {
    return {
      databasesUsed: ['finance'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'finance',
          purpose: 'Fetch available fee discounts',
          sql: 'SELECT discount_id, discount_name, discount_type, discount_value, criteria FROM discounts ORDER BY discount_id ASC',
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  // 8. Students list / filtered by admission date, grade, or gender
  if (q.includes('student') && !q.includes('mark') && !q.includes('score') && !q.includes('top') && !q.includes('average')) {
    const conditions = [];
    const isoDate = extractIsoDate(q);
    if (isoDate && (q.includes('join') || q.includes('admit') || q.includes('admission') || q.includes('enroll'))) {
      conditions.push(`s.admission_date = '${isoDate}'`);
    }
    const gradeNumber = extractGradeNumber(q);
    if (gradeNumber) {
      conditions.push(`c.class_name ILIKE '%Grade ${gradeNumber}%'`);
    }
    if (/\bfemale\b|\bgirls?\b/i.test(q)) {
      conditions.push(`s.gender = 'Female'`);
    } else if (/\bmale\b|\bboys?\b/i.test(q)) {
      conditions.push(`s.gender = 'Male'`);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')} ` : '';
    return {
      databasesUsed: ['academic'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch matching students',
          sql: `SELECT s.student_id, s.admission_number, s.student_name, s.gender, c.class_name, sec.section_name, s.admission_date, s.parent_name, s.contact_number FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id ${whereSql}ORDER BY s.student_id ASC`,
        },
      ],
      chartSuggestion: { type: 'none' },
    };
  }

  // 9. Top N / average marks overview (only for academic/marks queries)
  const topMatch = q.match(/top\s+(\d+)/);
  const limit = topMatch ? Math.min(Number(topMatch[1]), 100) : 100;
  return {
    databasesUsed: ['academic'],
    joinKey: null,
    joinType: 'inner',
    queries: [
      {
        db: 'academic',
        purpose: topMatch ? `Fetch top ${limit} students by average marks` : 'Fetch student average marks across subjects',
        sql: `SELECT s.student_id, s.student_name, c.class_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks FROM students s JOIN classes c ON s.class_id = c.class_id JOIN marks m ON s.student_id = m.student_id GROUP BY s.student_id, s.student_name, c.class_name ORDER BY average_marks DESC LIMIT ${limit}`,
      },
    ],
    chartSuggestion: {
      type: 'bar',
      title: topMatch ? `Top ${limit} Students by Average Marks` : 'Student Average Marks',
      xKey: 'student_name',
      yKeys: ['average_marks'],
    },
  };
}

async function generatePlan(question, history = []) {
  if (!openaiClient) {
    return { plan: await buildFallbackPlan(question, history), mode: 'local-fallback' };
  }

  try {
    const recentHistory = history.slice(-6).map((m) => ({ role: m.role, content: m.content }));
    const completion = await openaiClient.chat.completions.create({
      model: env.OPENAI_MODEL,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PLANNER_SYSTEM_PROMPT },
        ...recentHistory,
        { role: 'user', content: question },
      ],
    });

    const raw = completion.choices[0]?.message?.content;
    if (!raw) throw new Error('OpenAI returned an empty query plan.');

    return { plan: JSON.parse(raw), mode: 'openai' };
  } catch (err) {
    console.warn('[EduMind AI] OpenAI call failed, falling back to local planner:', err.message);
    return { plan: await buildFallbackPlan(question, history), mode: 'local-fallback' };
  }
}

function formatRowBullet(r) {
  const parts = [];
  const label = r.student_name || r.teacher_name || r.class_name || r.discount_name || (r.leave_id ? `Leave #${r.leave_id}` : null);
  if (label) parts.push(`**${label}**`);
  if (r.class_name && r.student_name) parts.push(`(${r.class_name}${r.section_name ? ` ${r.section_name}` : ''})`);
  if (r.admission_number) parts.push(`· Admission #: **${r.admission_number}**`);
  if (r.subject_name) parts.push(`· ${r.subject_name}`);
  if (r.marks_obtained !== undefined) parts.push(`· Score: **${r.marks_obtained}/${r.maximum_marks ?? 100}**`);
  if (r.average_marks !== undefined) parts.push(`· Avg Marks: **${r.average_marks}**`);
  if (r.attendance_percentage !== undefined) parts.push(`· Attendance: **${r.attendance_percentage}%**`);
  if (r.payment_status && r.salary_month === undefined) parts.push(`· Fee Status: **${r.payment_status}**`);
  if (r.salary_month) parts.push(`· Month: **${r.salary_month}** · Paid: **$${Number(r.paid_amount || 0).toLocaleString()}** · Due: **$${Number(r.salary_due || 0).toLocaleString()}** (${r.payment_status})`);
  if (r.total_sessions_taken !== undefined) parts.push(`· Sessions: **${r.total_sessions_taken}/${r.total_allotted_sessions}** (${r.session_completion_pct}%)`);
  if (r.balance_due !== undefined) parts.push(`(Balance Due: **$${Number(r.balance_due).toLocaleString()}**)`);
  if (r.collected_amount !== undefined) parts.push(`· Collected: **$${Number(r.collected_amount).toLocaleString()}**, Pending: **$${Number(r.pending_amount || 0).toLocaleString()}**`);
  if (r.qualification) parts.push(`· ${r.qualification}`);
  if (r.discount_value !== undefined) parts.push(`· ${r.discount_type === 'Percentage' ? `${r.discount_value}%` : `$${r.discount_value}`} off (${r.criteria})`);
  if (r.reason && r.status) parts.push(`· ${r.reason} (${r.status})`);
  return `- ${parts.join(' ')}`;
}

async function synthesizeAnswer(question, combinedRows, queryLogs, mode) {
  const isCountQuery = /\b(how many|count|number of|total)\b/i.test(question);

  if (!combinedRows.length) {
    if (isCountQuery) {
      return 'There are **0** matching records in the school databases for that query.';
    }
    return "I checked the school databases for that, and I couldn't find any matching records.";
  }

  if (!openaiClient || mode !== 'openai') {
    const topRows = combinedRows.slice(0, 6);
    const bullets = topRows.map(formatRowBullet).join('\n');
    const lead = isCountQuery
      ? `There ${combinedRows.length === 1 ? 'is' : 'are'} **${combinedRows.length}** matching ${combinedRows.length === 1 ? 'record' : 'records'} in the school databases:`
      : `Here is what I found in the school records (${combinedRows.length} ${combinedRows.length === 1 ? 'record' : 'records'}):`;

    if (combinedRows.length <= 6) {
      return `${lead}\n\n${bullets}`;
    }
    return `${lead}\n\n${bullets}\n\nYou can expand the table below to view all ${combinedRows.length} records.`;
  }

  const summaryRows = combinedRows.slice(0, 25);
  const completion = await openaiClient.chat.completions.create({
    model: env.OPENAI_MODEL,
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'You are EduMind AI having a natural, helpful two-person conversation. Summarize ONLY the database query results below in 2-4 conversational sentences. Mention key numbers and student/teacher names observed in the data.',
      },
      {
        role: 'user',
        content: `Question: ${question}\nTotal rows: ${combinedRows.length}\nSample rows: ${JSON.stringify(summaryRows)}`,
      },
    ],
  });

  return completion.choices[0]?.message?.content?.trim() || `I found ${combinedRows.length} matching record(s).`;
}

export async function processNaturalLanguageQuery(question, onProgress = () => {}, history = []) {
  const conversationalReply = getConversationalReply(question);
  if (conversationalReply) {
    return {
      question,
      mode: 'conversational',
      databasesUsed: [],
      joinKey: null,
      queries: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: conversationalReply,
    };
  }

  const invalidDateMsg = checkInvalidDateInText(question);
  if (invalidDateMsg) {
    return {
      question,
      mode: 'clarification',
      databasesUsed: [],
      joinKey: null,
      queries: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: invalidDateMsg,
    };
  }

  if (!(await isDatabaseRelatedQuestion(question, history))) {
    return {
      question,
      mode: 'restricted',
      restricted: true,
      databasesUsed: [],
      joinKey: null,
      queries: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: OUT_OF_SCOPE_MESSAGE,
    };
  }

  onProgress('planning', {
    message: 'Understanding your question and checking the relevant school databases...',
  });

  if (!openaiClient && isDemoMode('academic')) {
    const localResult = answerWithLocalEngine(question, history);
    onProgress('synthesizing', {
      message: `Found ${localResult.rowCount} record(s)...`,
      rowCount: localResult.rowCount,
    });
    return {
      question,
      mode: 'local-engine',
      joinKey: null,
      queries: [],
      ...localResult,
    };
  }

  const { plan, mode } = await generatePlan(question, history);

  if (plan?.outOfScope || !plan?.queries?.length) {
    return {
      question,
      mode: 'restricted',
      restricted: true,
      databasesUsed: [],
      joinKey: null,
      queries: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: OUT_OF_SCOPE_MESSAGE,
    };
  }

  onProgress('executing', {
    message: `Checking ${plan.queries.length} database query(s) across [${(plan.databasesUsed || []).join(', ')}]...`,
    databasesUsed: plan.databasesUsed || [],
  });
  const { queryLogs, combinedRows } = await executeQueryPlan(plan);

  onProgress('synthesizing', {
    message: `Putting together ${combinedRows.length} record(s) for you...`,
    rowCount: combinedRows.length,
  });
  const answer = await synthesizeAnswer(question, combinedRows, queryLogs, mode);

  return {
    question,
    mode,
    databasesUsed: plan.databasesUsed || queryLogs.map((q) => q.db),
    joinKey: plan.joinKey || null,
    queries: queryLogs,
    rowCount: combinedRows.length,
    data: combinedRows,
    chart: plan.chartSuggestion || { type: 'none' },
    answer,
  };
}
