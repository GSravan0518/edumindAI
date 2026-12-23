import OpenAI from 'openai';
import { env } from '../config/env.js';
import { getSchemaPromptText } from './schemaRegistry.js';
import { executeQueryPlan } from './queryOrchestrator.js';

const hasRealOpenAiKey =
  Boolean(env.OPENAI_API_KEY) && !env.OPENAI_API_KEY.includes('your-openai-api-key');
const openaiClient = hasRealOpenAiKey ? new OpenAI({ apiKey: env.OPENAI_API_KEY }) : null;

const GREETING_RE = /^(hi|hello|hey|good\s+(morning|afternoon|evening)|howdy|greetings|thanks|thank\s+you|thx|ok|okay|bye|goodbye)[!.\s?]*$/i;

const DB_KEYWORDS = [
  'student', 'students', 'pupil', 'admission', 'parent',
  'teacher', 'teachers', 'faculty', 'staff',
  'class', 'classes', 'grade', 'section', 'sections',
  'subject', 'subjects', 'math', 'mathematics', 'science', 'english', 'history', 'computer',
  'exam', 'exams', 'mark', 'marks', 'score', 'scores', 'scored', 'average', 'top', 'lowest', 'highest',
  'fee', 'fees', 'payment', 'payments', 'paid', 'pending', 'overdue', 'unpaid', 'due', 'balance', 'discount', 'discounts', 'tuition', 'revenue', 'collection', 'billed',
  'attendance', 'absent', 'present', 'late', 'excused', 'session', 'sessions', 'leave', 'leaves',
  'risk', 'alert', 'alerts', 'database', 'databases', 'school',
  'aarav', 'ananya', 'vivaan', 'diya', 'ishaan', 'saanvi', 'rohan', 'myra', 'aditya', 'kavya', 'arnav', 'kabir', 'meera', 'arjun', 'priya', 'vikram',
];

function isGreeting(question) {
  return GREETING_RE.test(question.trim());
}

function isDatabaseRelatedQuestion(question, history = []) {
  const q = question.toLowerCase();
  if (DB_KEYWORDS.some((kw) => q.includes(kw))) return true;

  // Allow short conversational follow-ups if the previous turn was a database query
  const isFollowUp = /\b(them|those|these|their|they|he|she|his|her|more|details|list|show|filter|sort|who)\b/i.test(q);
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

/**
 * Deterministic fallback planner when OPENAI_API_KEY is not configured,
 * supporting core single-DB and cross-DB school queries out of the box.
 */
function buildFallbackPlan(question) {
  const q = question.toLowerCase();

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
          purpose: `Find students scoring below ${mathThreshold} in Mathematics`,
          sql: `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, sub.subject_name, m.marks_obtained, m.maximum_marks FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id JOIN marks m ON s.student_id = m.student_id JOIN subjects sub ON m.subject_id = sub.subject_id WHERE sub.subject_name ILIKE '%Math%' AND m.marks_obtained < ${Number(mathThreshold)}`,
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

  // 3. Pending / overdue / general student fees
  if (q.includes('fee') || q.includes('payment') || q.includes('revenue') || q.includes('discount') || q.includes('balance')) {
    const onlyPending = q.includes('pending') || q.includes('overdue') || q.includes('unpaid') || q.includes('due');
    const whereClause = onlyPending ? `WHERE payment_status IN ('Pending', 'Partial', 'Overdue')` : '';
    return {
      databasesUsed: ['academic', 'finance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch student names and classes',
          sql: 'SELECT s.student_id, s.admission_number, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id',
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

  // 5. Attendance below threshold or general attendance
  if (q.includes('attendance')) {
    const thresholdMatch = q.match(/(?:below|under|less than|<)\s*(\d+)/);
    const threshold = thresholdMatch ? Number(thresholdMatch[1]) : null;
    const havingClause = threshold !== null
      ? `HAVING (SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100 < ${threshold}`
      : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      joinKey: 'student_id',
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch student names and classes',
          sql: 'SELECT s.student_id, s.student_name, c.class_name FROM students s JOIN classes c ON s.class_id = c.class_id',
        },
        {
          db: 'attendance',
          purpose: threshold !== null ? `Find students with attendance below ${threshold}%` : 'Calculate attendance percentage per student',
          sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id ${havingClause} ORDER BY attendance_percentage ASC`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: threshold !== null ? `Students with Attendance Below ${threshold}%` : 'Student Attendance Percentage',
        xKey: 'student_name',
        yKeys: ['attendance_percentage'],
      },
    };
  }

  // 6. Teachers & assigned subjects
  if (q.includes('teacher') || q.includes('faculty')) {
    return {
      databasesUsed: ['academic'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch teachers and their assigned subjects and classes',
          sql: 'SELECT t.teacher_id, t.teacher_name, t.qualification, sub.subject_name, c.class_name FROM teachers t LEFT JOIN teacher_subjects ts ON t.teacher_id = ts.teacher_id LEFT JOIN subjects sub ON ts.subject_id = sub.subject_id LEFT JOIN classes c ON ts.class_id = c.class_id ORDER BY t.teacher_id ASC',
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

  // 8. All students list
  if (q.includes('student') && !q.includes('mark') && !q.includes('score') && !q.includes('top') && !q.includes('average')) {
    return {
      databasesUsed: ['academic'],
      joinKey: null,
      joinType: 'inner',
      queries: [
        {
          db: 'academic',
          purpose: 'Fetch students with class and section details',
          sql: 'SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name, s.parent_name, s.contact_number FROM students s JOIN classes c ON s.class_id = c.class_id JOIN sections sec ON s.section_id = sec.section_id ORDER BY s.student_id ASC',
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
    return { plan: buildFallbackPlan(question), mode: 'local-fallback' };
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
    return { plan: buildFallbackPlan(question), mode: 'local-fallback' };
  }
}

async function synthesizeAnswer(question, combinedRows, queryLogs, mode) {
  if (!combinedRows.length) {
    return "I checked the school databases for that, and I couldn't find any matching records.";
  }

  if (!openaiClient || mode !== 'openai') {
    const previewNames = combinedRows
      .slice(0, 3)
      .map((r) => r.student_name || r.teacher_name || r.class_name || r.discount_name)
      .filter(Boolean);
    const namesText = previewNames.length
      ? ` — including ${previewNames.join(', ')}${combinedRows.length > previewNames.length ? ', and others' : ''}`
      : '';
    return `I found ${combinedRows.length} matching record${combinedRows.length === 1 ? '' : 's'} in our school databases${namesText}. Here are the details:`;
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
  if (isGreeting(question)) {
    const lower = question.trim().toLowerCase();
    const reply = lower.includes('thank')
      ? "You're welcome! Let me know if you'd like to check anything else from the school's Academic, Finance, or Attendance databases."
      : lower.includes('bye')
        ? 'Goodbye! Feel free to come back whenever you need insights from the school databases.'
        : "Hi there! I'm EduMind AI. Ask me anything about our school's Academic, Finance, or Attendance records—such as student marks, fee balances, or attendance.";
    return {
      question,
      mode: 'conversational',
      databasesUsed: [],
      joinKey: null,
      queries: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: reply,
    };
  }

  if (!isDatabaseRelatedQuestion(question, history)) {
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
      answer:
        "I'm strictly restricted to EduMind's school databases (Academic, Finance, and Attendance). I can't answer general questions outside those records—try asking about students, teachers, marks, fees, payments, or attendance.",
    };
  }

  onProgress('planning', {
    message: 'Understanding your question and checking the relevant school databases...',
  });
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
      answer:
        "I'm strictly restricted to EduMind's school databases (Academic, Finance, and Attendance). Please ask a question about students, marks, fees, or attendance.",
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
