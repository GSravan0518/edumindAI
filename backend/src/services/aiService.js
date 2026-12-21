import OpenAI from 'openai';
import { env } from '../config/env.js';
import { getSchemaPromptText } from './schemaRegistry.js';
import { executeQueryPlan } from './queryOrchestrator.js';

const hasRealOpenAiKey =
  Boolean(env.OPENAI_API_KEY) && !env.OPENAI_API_KEY.includes('your-openai-api-key');
const openaiClient = hasRealOpenAiKey ? new OpenAI({ apiKey: env.OPENAI_API_KEY }) : null;

const PLANNER_SYSTEM_PROMPT = `You are EduMind AI, an expert multi-database SQL architect for a school management system.
You have access to THREE independent relational databases. You CANNOT write cross-database SQL JOINs directly because they live on separate database servers. Instead, you must generate separate read-only SELECT queries for each needed database and specify a shared joinKey (usually "student_id", "teacher_id", or "class_id") so the backend can combine the results.

${getSchemaPromptText()}

CRITICAL RULES:
1. Generate ONLY valid, read-only SELECT queries (no INSERT, UPDATE, DELETE, DROP, comments, or semicolons).
2. Use PostgreSQL syntax for "academic" and "attendance" (e.g., ROUND(x::numeric, 2), ILIKE, COALESCE).
3. Use MySQL syntax for "finance" (e.g., ROUND(x, 2), LIKE, COALESCE).
4. Whenever combining results across multiple databases, EVERY query in "queries" MUST select the shared "joinKey" column (e.g., student_id) with the exact same column alias.
5. Use "joinType": "inner" when the user asks for records matching conditions across multiple databases (e.g., "attendance below 75% AND pending fees AND marks below 40"). Use "joinType": "left" when enriching a primary list with optional data.
6. Return ONLY a JSON object matching this exact schema:
{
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

  // Cross-DB: attendance < 75%, pending/overdue/partial fees, math < 40 (or general at-risk)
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

  if (q.includes('fee') || q.includes('payment') || q.includes('revenue') || q.includes('discount')) {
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
          purpose: 'Fetch student fee balances and payment status',
          sql: 'SELECT student_id, total_fee, paid_amount, (total_fee - paid_amount) AS balance_due, payment_status, due_date FROM student_fees ORDER BY balance_due DESC',
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: 'Student Fee Breakdown (Total vs Paid)',
        xKey: 'student_name',
        yKeys: ['total_fee', 'paid_amount'],
      },
    };
  }

  if (q.includes('attendance') || q.includes('leave')) {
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
          purpose: 'Calculate attendance percentage per student',
          sql: `SELECT student_id, COUNT(*) AS total_sessions, SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_sessions, ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) AS attendance_percentage FROM student_attendance GROUP BY student_id ORDER BY attendance_percentage ASC`,
        },
      ],
      chartSuggestion: {
        type: 'bar',
        title: 'Student Attendance Percentage',
        xKey: 'student_name',
        yKeys: ['attendance_percentage'],
      },
    };
  }

  // Default: academic marks overview
  return {
    databasesUsed: ['academic'],
    joinKey: null,
    joinType: 'inner',
    queries: [
      {
        db: 'academic',
        purpose: 'Fetch student average marks across subjects',
        sql: `SELECT s.student_id, s.student_name, c.class_name, ROUND(AVG(m.marks_obtained)::numeric, 2) AS average_marks FROM students s JOIN classes c ON s.class_id = c.class_id JOIN marks m ON s.student_id = m.student_id GROUP BY s.student_id, s.student_name, c.class_name ORDER BY average_marks DESC`,
      },
    ],
    chartSuggestion: {
      type: 'bar',
      title: 'Student Average Marks',
      xKey: 'student_name',
      yKeys: ['average_marks'],
    },
  };
}

async function generatePlan(question) {
  if (!openaiClient) {
    return { plan: buildFallbackPlan(question), mode: 'local-fallback' };
  }

  try {
    const completion = await openaiClient.chat.completions.create({
      model: env.OPENAI_MODEL,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PLANNER_SYSTEM_PROMPT },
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
    return 'No matching records were found across the queried databases for your request.';
  }

  if (!openaiClient || mode !== 'openai') {
    const dbNames = [...new Set(queryLogs.map((l) => l.db))].join(', ');
    return `Found ${combinedRows.length} matching record(s) by querying [${dbNames}]. See the structured table and visualization below for full details.`;
  }

  const summaryRows = combinedRows.slice(0, 25);
  const completion = await openaiClient.chat.completions.create({
    model: env.OPENAI_MODEL,
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'You are EduMind AI. Summarize the database query results clearly, concisely, and accurately in 2-4 sentences. Mention key numbers and student/teacher names observed in the data.',
      },
      {
        role: 'user',
        content: `Question: ${question}\nTotal rows: ${combinedRows.length}\nSample rows: ${JSON.stringify(summaryRows)}`,
      },
    ],
  });

  return completion.choices[0]?.message?.content?.trim() || `Found ${combinedRows.length} matching record(s).`;
}

export async function processNaturalLanguageQuery(question, onProgress = () => {}) {
  onProgress('planning', {
    message: 'Analyzing natural-language question and selecting target databases...',
  });
  const { plan, mode } = await generatePlan(question);

  onProgress('executing', {
    message: `Validating & executing ${plan.queries?.length || 0} read-only SQL query(s) across [${(plan.databasesUsed || []).join(', ')}]...`,
    databasesUsed: plan.databasesUsed || [],
  });
  const { queryLogs, combinedRows } = await executeQueryPlan(plan);

  onProgress('synthesizing', {
    message: `Combining ${combinedRows.length} joined record(s) and generating insights...`,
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
