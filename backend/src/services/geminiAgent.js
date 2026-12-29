/**
 * Gemini Tool-Calling Database Agent.
 *
 * Gives Gemini full, live, read-only access over all three connected school
 * databases via typed backend-validated tools instead of brittle regex routing
 * or static prompt dumps. Every SQL call passes through AST validation, RBAC
 * enforcement, role-based masking, and audit logging.
 */

import { GoogleGenAI, Type, createPartFromFunctionResponse } from '@google/genai';
import { env } from '../config/env.js';
import { executeQuery } from '../config/databases.js';
import { getSchemaPromptText } from './schemaRegistry.js';
import { validateSql } from './sqlValidator.js';
import { applyRoleMasking } from './securityGuard.js';
import { canAccessFinance } from './financeIntelligenceService.js';
import { getDailyAttendanceSummary, getStudentsByAttendanceStatus, getWeekdayName } from './attendanceIntelligenceService.js';

let client = null;

function getClient() {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.includes('your-gemini-api-key')) return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return client;
}

const AGENT_TIMEOUT_MS = 18_000;
const MAX_TOOL_STEPS = 5;

function withTimeout(promise, ms = AGENT_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Gemini agent timed out after ${ms}ms.`);
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const TOOL_DECLARATIONS = [
  {
    name: 'get_school_context',
    description:
      'Returns live school metadata: total students, total teachers, class names, subject names, exam names/dates, attendance date range, school holidays, and (if authorized) payment/salary months. Call this when unsure about available dates, exams, or exact labels.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'run_read_only_sql',
    description:
      'Executes a single read-only SELECT (or WITH CTE) SQL query against one of the three independent databases: "academic" (PostgreSQL), "attendance" (PostgreSQL), or "finance" (MySQL). Never perform cross-DB SQL JOINs; instead query each DB separately and correlate by student_id, teacher_id, or class_id. Returns up to 40 sample rows to the model while full rows (up to 1000) are preserved for the UI table/CSV.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        db: {
          type: Type.STRING,
          description: 'Target database key: "academic", "finance", or "attendance".',
        },
        purpose: {
          type: Type.STRING,
          description: 'Brief plain-English description of what this query fetches.',
        },
        sql: {
          type: Type.STRING,
          description: 'Valid single read-only SELECT query for the target dialect (PostgreSQL for academic/attendance, MySQL for finance). No semicolons or comments.',
        },
      },
      required: ['db', 'sql'],
    },
  },
  {
    name: 'lookup_person',
    description:
      'Searches real students and teachers by name (partial/fuzzy) or admission number (e.g., ADM-2024-0003). Always call this when the user asks about a specific named person.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Student or teacher name (or admission number).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_daily_attendance',
    description:
      'Returns verified daily attendance summary for a YYYY-MM-DD date, accurately distinguishing holidays, weekends, unrecorded dates, and recorded sessions. Optionally pass status ("Present", "Absent", "Late", "Excused") to include the full matching student list with names and admission numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Target date in YYYY-MM-DD format.',
        },
        grade_number: {
          type: Type.STRING,
          description: 'Optional grade number like "8", "9", "10", "11", or "12".',
        },
        status: {
          type: Type.STRING,
          description: 'Optional status filter: "Present", "Absent", "Late", or "Excused". When provided, returns the matching students with names.',
        },
      },
      required: ['date'],
    },
  },
];

let cachedSchoolContext = { at: 0, value: null };

async function getCachedSchoolContext(userRole) {
  const now = Date.now();
  if (!cachedSchoolContext.value || now - cachedSchoolContext.at > 5 * 60_000) {
    cachedSchoolContext = { at: now, value: await runGetSchoolContext('admin') };
  }
  const full = cachedSchoolContext.value;
  if (canAccessFinance(userRole)) return full;
  const { payment_months, salary_months, ...safe } = full;
  return safe;
}

function buildAgentSystemPrompt(userRole, schoolContext = null) {
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const weekday = getWeekdayName(todayIso);
  const roleNote =
    userRole === 'teacher'
      ? 'USER ROLE: teacher. This user is NOT permitted to access confidential financial records (student fees, payments, discounts, scholarships, or teacher salaries). Do not attempt to reveal financial figures; politely state they lack permission if asked.'
      : `USER ROLE: ${userRole}.`;
  const contextBlock = schoolContext
    ? `\nLIVE SCHOOL SNAPSHOT (pre-loaded — no need to call get_school_context unless refreshing):\n${JSON.stringify(schoolContext)}\n`
    : '';

  return `You are EduMind AI, an intelligent, conversational school assistant with live read-only access to the school's three relational databases via tools.

Today's date is ${todayIso} (${weekday}).
${roleNote}
${contextBlock}
${getSchemaPromptText()}

STRICT RULES:
1. ENGLISH ONLY: Always respond in clear, natural, professional English.
2. LIVE DATA IS THE ONLY SOURCE OF TRUTH: Never invent, guess, or assume any student, teacher, date, percentage, mark, attendance figure, or payment amount. Always call tools to verify facts before answering.
3. FULL CONVERSATION UNDERSTANDING: Use the conversation history naturally to resolve follow-ups like "and their names", "highest", "only grade 10", "his fees", "compare them", "what about yesterday?". If a prior turn asked about lowest attendance and the user says "highest", answer highest attendance!
4. DOMAIN BOUNDARY: Only answer questions about the school management system. For unrelated topics (weather, trivia, coding, news), reply exactly: "Sorry, I can't have access for that data." without calling tools.
5. EXACT LABELS & ENUMS:
   - classes.class_name values are ALWAYS 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12' (NEVER '10th Grade').
   - PostgreSQL strings are case-sensitive: 'Present', 'Absent', 'Late', 'Excused', 'Pending', 'Approved', 'Rejected', 'Overdue', 'Issued', 'Returned', 'Achievement', 'Sports', 'Competition', 'Disciplinary'.
   - Unpaid fees/salaries include payment_status IN ('Pending', 'Partial', 'Overdue') — never filter only 'Pending' when asked about pending/due/unpaid balances.
6. REAL-WORLD LOGIC:
   - Never confuse a filtered subset (e.g., 429 students present on Friday) with total enrolled students (520).
   - Never treat missing/unrecorded attendance dates, weekends, or holidays as absences or "everyone present". Use get_daily_attendance for date-specific attendance questions.
   - Always resolve student/teacher IDs to real names (never say "student 12" or "teacher 5").
   - For marks rankings/toppers, include average_marks, total_marks, and max_total (and handle ties cleanly).
   - For missing records (e.g. a student name that doesn't exist), state plainly that no matching record was found.
   - Never claim there is a single homeroom teacher if none exists; list assigned subject teachers from teacher_subjects.
   - Period-by-period bell timings and room numbers are not stored in the schema; disclose that honestly if asked about timetables.
7. SQL SAFETY: Write read-only SELECT/WITH queries only. No semicolons, comments, or invented tables. PostgreSQL dialect for "academic"/"attendance"; MySQL dialect for "finance".
8. CONVERSATIONAL STYLE:
   - Sound calm, direct, and helpful like ChatGPT — NOT like a database report.
   - NEVER mention "database", "SQL", "query", "tool", "table", or "on file within the system".
   - Format currency with "$" and US commas (e.g., $813,650).
   - Keep answers concise (1–3 sentences for simple questions; short bullet preview when listing many items, noting the full list is available below).`;
}

async function runGetSchoolContext(userRole) {
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [stCnt, teCnt, classes, subjects, exams, attRange, holidays] = await Promise.all([
    executeQuery('academic', 'SELECT COUNT(*)::int AS cnt FROM students'),
    executeQuery('academic', 'SELECT COUNT(*)::int AS cnt FROM teachers'),
    executeQuery('academic', 'SELECT class_id, class_name FROM classes ORDER BY class_id'),
    executeQuery('academic', 'SELECT subject_id, subject_name FROM subjects ORDER BY subject_id'),
    executeQuery('academic', "SELECT exam_id, exam_name, TO_CHAR(exam_date,'YYYY-MM-DD') AS exam_date, academic_year FROM exams ORDER BY exam_date"),
    executeQuery('attendance', "SELECT TO_CHAR(MIN(attendance_date),'YYYY-MM-DD') AS min_date, TO_CHAR(MAX(attendance_date),'YYYY-MM-DD') AS max_date, COUNT(DISTINCT attendance_date)::int AS recorded_days FROM attendance_sessions"),
    executeQuery('academic', "SELECT title, TO_CHAR(event_date,'YYYY-MM-DD') AS event_date FROM school_events WHERE event_type = 'Holiday' ORDER BY event_date"),
  ]);

  const ctx = {
    today_date: todayIso,
    today_weekday: getWeekdayName(todayIso),
    total_students: stCnt[0]?.cnt || 0,
    total_teachers: teCnt[0]?.cnt || 0,
    classes,
    subjects,
    exams,
    attendance_range: attRange[0] || null,
    holidays,
  };

  if (canAccessFinance(userRole)) {
    const [payMonths, salMonths] = await Promise.all([
      executeQuery('finance', "SELECT DATE_FORMAT(payment_date,'%Y-%m') AS month, COUNT(*) AS cnt, ROUND(SUM(amount_paid),2) AS total FROM payments GROUP BY DATE_FORMAT(payment_date,'%Y-%m') ORDER BY month"),
      executeQuery('finance', "SELECT salary_month, COUNT(*) AS cnt FROM faculty_salaries GROUP BY salary_month ORDER BY salary_month"),
    ]);
    ctx.payment_months = payMonths;
    ctx.salary_months = salMonths.map((r) => r.salary_month);
  }
  return ctx;
}

async function runLookupPerson(queryText, userRole) {
  const q = String(queryText || '').trim();
  if (!q) return { students: [], teachers: [] };
  const pattern = `%${q}%`;
  const [students, teachers] = await Promise.all([
    executeQuery(
      'academic',
      `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, s.gender, s.parent_name, s.contact_number, s.email, TO_CHAR(s.date_of_birth,'YYYY-MM-DD') AS date_of_birth
       FROM students s
       JOIN classes c ON s.class_id = c.class_id
       JOIN sections sec ON s.section_id = sec.section_id
       WHERE s.student_name ILIKE $1 OR s.admission_number ILIKE $1
       ORDER BY s.student_id ASC
       LIMIT 10`,
      [pattern]
    ),
    executeQuery(
      'academic',
      `SELECT t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone,
              COALESCE(STRING_AGG(DISTINCT sub.subject_name, ', '), '') AS subjects,
              COALESCE(STRING_AGG(DISTINCT c.class_name, ', '), '') AS classes
       FROM teachers t
       LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id
       LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id
       LEFT JOIN classes c ON ts.class_id = c.class_id
       WHERE t.teacher_name ILIKE $1
       GROUP BY t.teacher_id, t.teacher_name, t.qualification, t.email, t.phone
       ORDER BY t.teacher_id ASC
       LIMIT 10`,
      [pattern]
    ),
  ]);

  return {
    students: applyRoleMasking(students, userRole),
    teachers: applyRoleMasking(teachers, userRole),
  };
}

/**
 * Runs the Gemini multi-step tool-calling agent over all three live databases.
 * Returns null if Gemini is unconfigured, throws a transient error so caller
 * falls back gracefully to the deterministic pipeline.
 */
export async function runGeminiAgent({ question, history = [], userRole = 'admin', onProgress = () => {} }) {
  const ai = getClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured.');
  }

  const contents = history.slice(-10).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '').slice(0, 1500) }],
  }));
  contents.push({ role: 'user', parts: [{ text: question }] });

  let schoolContext = null;
  try {
    schoolContext = await getCachedSchoolContext(userRole);
  } catch {
    // Non-fatal: agent can still call get_school_context tool
  }
  const systemInstruction = buildAgentSystemPrompt(userRole, schoolContext);
  const queryLogs = [];
  const databasesUsed = new Set();
  let bestDisplayRows = [];
  let sawForbiddenFinance = false;

  onProgress('planning', { message: 'Thinking through your question...' });

  for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
    const response = await withTimeout(
      ai.models.generateContent({
        model: env.GEMINI_MODEL,
        contents,
        config: {
          systemInstruction,
          temperature: 0.15,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        },
      })
    );

    const candidate = response.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const functionCalls = response.functionCalls || parts.filter((p) => p.functionCall).map((p) => p.functionCall);

    if (!functionCalls.length) {
      const answer = (response.text || '').trim();
      if (!answer) {
        throw new Error('Gemini agent returned an empty answer.');
      }

      const showTable =
        bestDisplayRows.length > 1 ||
        (bestDisplayRows.length === 1 && Object.keys(bestDisplayRows[0] || {}).length > 3);

      return {
        mode: sawForbiddenFinance && !databasesUsed.size ? 'forbidden' : 'gemini-agent',
        restricted: sawForbiddenFinance && !databasesUsed.size,
        databasesUsed: [...databasesUsed],
        joinKey: databasesUsed.size > 1 ? 'student_id' : null,
        queries: queryLogs,
        rowCount: bestDisplayRows.length,
        data: bestDisplayRows,
        chart: { type: 'none' },
        showTable,
        answer,
      };
    }

    // Preserve model turn (including functionCall parts & any thought signatures)
    contents.push(candidate.content);

    const responseParts = [];
    for (const call of functionCalls) {
      const name = call.name;
      const args = call.args || {};
      let toolResult;

      try {
        if (name === 'get_school_context') {
          onProgress('executing', { message: 'Checking school schedule and metadata...' });
          toolResult = await runGetSchoolContext(userRole);
        } else if (name === 'lookup_person') {
          onProgress('executing', { message: `Looking up "${args.query || ''}"...`, databasesUsed: ['academic'] });
          databasesUsed.add('academic');
          toolResult = await runLookupPerson(args.query, userRole);
          const combined = [...(toolResult.students || []), ...(toolResult.teachers || [])];
          if (combined.length) bestDisplayRows = combined;
        } else if (name === 'get_daily_attendance') {
          const targetDate = String(args.date || '').trim();
          onProgress('executing', { message: `Checking attendance for ${targetDate}...`, databasesUsed: ['academic', 'attendance'] });
          databasesUsed.add('attendance');
          if (args.status) {
            databasesUsed.add('academic');
            const res = await getStudentsByAttendanceStatus(targetDate, args.status, { gradeNumber: args.grade_number || null });
            const masked = applyRoleMasking(res.students || [], userRole);
            if (masked.length) bestDisplayRows = masked;
            toolResult = {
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
              matchingCount: masked.length,
              sampleMatchingStudents: masked.slice(0, 25),
            };
          } else {
            const res = await getDailyAttendanceSummary(targetDate, { gradeNumber: args.grade_number || null });
            if (res.absentStudents?.length && /\b(absent|absence|missed|missing)\b/i.test(question)) {
              databasesUsed.add('academic');
              bestDisplayRows = applyRoleMasking(res.absentStudents, userRole);
            }
            toolResult = {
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
              sampleAbsentStudents: (res.absentStudents || []).slice(0, 25),
            };
          }
        } else if (name === 'run_read_only_sql') {
          const db = String(args.db || '').trim().toLowerCase();
          const sql = String(args.sql || '').trim();
          const purpose = String(args.purpose || '');

          if (db === 'finance' && !canAccessFinance(userRole)) {
            sawForbiddenFinance = true;
            toolResult = { error: "Permission denied: your current role cannot access confidential financial records." };
          } else {
            const check = validateSql(db, sql, { defaultLimit: 1000 });
            if (!check.valid) {
              toolResult = { error: `SQL validation rejected: ${check.error}` };
            } else {
              onProgress('executing', { message: `Checking ${db} records...`, databasesUsed: [db] });
              const t0 = Date.now();
              const rows = await executeQuery(db, check.sql);
              const masked = applyRoleMasking(rows, userRole);
              const durationMs = Date.now() - t0;
              databasesUsed.add(db);
              queryLogs.push({ db, purpose, sql: check.sql, rowCount: masked.length, durationMs });
              if (masked.length) {
                bestDisplayRows = masked;
              }
              toolResult = {
                db,
                rowCount: masked.length,
                truncatedToSample: masked.length > 40,
                rows: masked.slice(0, 40),
              };
            }
          }
        } else {
          toolResult = { error: `Unknown tool: ${name}` };
        }
      } catch (toolErr) {
        toolResult = { error: toolErr.message || 'Tool execution failed.' };
      }

      responseParts.push(createPartFromFunctionResponse(call.id || name, name, toolResult));
    }

    onProgress('synthesizing', { message: 'Preparing your answer...' });
    contents.push({ role: 'user', parts: responseParts });
  }

  throw new Error('Gemini agent reached max tool steps without producing a final response.');
}
