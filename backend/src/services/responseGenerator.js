/**
 * Natural-Language Response Generation Service.
 *
 * Converts verified database results + structured intent into clear,
 * professional English replies that sound like a helpful AI assistant
 * rather than a raw database report. Never fabricates facts and rejects
 * bogus LLM refusals when valid rows exist.
 */

import { isGeminiConfigured, streamTextWithGemini } from './geminiProvider.js';

const BOGUS_REFUSAL_RE =
  /\b(i'?m sorry|sorry,?\s*but|don'?t have that information|do not have that information|cannot provide that information|no information available|cannot find that information|don'?t have access)\b/i;

const SYNTHESIS_SYSTEM_PROMPT = [
  'You are EduMind AI, a calm, professional school assistant talking naturally with a user in plain English ONLY.',
  'Every row provided below ALREADY came from the connected school records and answers the user\'s question.',
  'Rules:',
  '- Answer directly in natural, conversational English (1–3 concise sentences when possible).',
  '- NEVER say "I\'m sorry, I don\'t have that information" or refuse when rows are provided.',
  '- NEVER mention "database", "database records", "SQL", "query result", "on file within the system", or "table".',
  '- Format money with "$" (e.g., $5,500/month for monthly salaries).',
  '- Only state facts and numbers actually present in the provided data — never invent names, totals, or percentages.',
  '- If the user asked for a "class teacher" and multiple subject teachers are returned, briefly note that no single homeroom teacher is designated and list the assigned subject teachers with their subjects.',
  '- If a student\'s attendance is below 75%, frame it professionally (e.g., "may need follow-up") rather than harshly.',
].join('\n');

function formatCurrency(val) {
  const num = Number(val);
  return Number.isFinite(num) ? `$${num.toLocaleString('en-US')}` : String(val);
}

function formatBullet(r) {
  const parts = [];
  const label = r.student_name || r.teacher_name || r.title || r.class_name || r.reason || (r.leave_id ? `Leave #${r.leave_id}` : null);
  if (label) parts.push(`**${label}**`);
  if (r.class_name && r.student_name) parts.push(`(${r.class_name}${r.section_name ? ` ${r.section_name}` : ''})`);
  if (r.admission_number) parts.push(`· ${r.admission_number}`);
  if (r.subject_name) parts.push(`· ${r.subject_name}`);
  if (r.classes_taught) parts.push(`· ${r.classes_taught}`);
  if (r.book_title) parts.push(`· "${r.book_title}" (${r.status}${r.due_date ? `, due ${String(r.due_date).slice(0, 10)}` : ''})`);
  if (r.assignment_title) parts.push(`· ${r.assignment_title} (${r.status})`);
  if (r.program_name) parts.push(`· ${r.program_name} (${formatCurrency(r.award_amount || 0)}, ${r.status})`);
  if (r.route_name) parts.push(`· ${r.route_name}, stop: ${r.pickup_stop}`);
  if (r.record_type && r.title) parts.push(`· ${r.record_type}`);
  if (r.event_type && r.event_date) parts.push(`· ${r.event_type} (${String(r.event_date).slice(0, 10)})`);
  if (r.marks_obtained !== undefined) parts.push(`· ${r.marks_obtained}/${r.maximum_marks ?? 100}`);
  if (r.average_marks !== undefined) parts.push(`· avg **${r.average_marks}**`);
  if (r.attendance_percentage !== undefined) parts.push(`· **${r.attendance_percentage}%** attendance`);
  if (r.absent_sessions !== undefined) parts.push(`· **${r.absent_sessions}** absence${Number(r.absent_sessions) === 1 ? '' : 's'}`);
  if (r.payment_status && r.salary_month === undefined) parts.push(`· ${r.payment_status}`);
  if (r.balance_due !== undefined) parts.push(`(${formatCurrency(r.balance_due)} due)`);
  if (r.salary_month) parts.push(`· ${r.salary_month}: ${formatCurrency(r.paid_amount || 0)} paid, ${formatCurrency(r.salary_due || 0)} due (${r.payment_status})`);
  if (r.total_sessions_taken !== undefined) parts.push(`· ${r.total_sessions_taken}/${r.total_allotted_sessions} sessions (${r.session_completion_pct}%)`);
  if (r.collected_amount !== undefined) parts.push(`· ${formatCurrency(r.collected_amount)} collected, ${formatCurrency(r.pending_amount || 0)} pending`);
  if (r.failed_count !== undefined) parts.push(`· **${r.failed_count}** student${Number(r.failed_count) === 1 ? '' : 's'} below passing`);
  if (r.discount_amount !== undefined) parts.push(`· ${formatCurrency(r.discount_amount)} (${r.reason || 'Discount'})`);
  if (r.reason && r.status && r.discount_amount === undefined) parts.push(`· ${r.reason} (${r.status})`);
  return `- ${parts.join(' ')}`;
}

/**
 * Produces a crisp, conversational deterministic English response directly from verified rows.
 */
export function buildNaturalFallbackResponse(intent, question, rows) {
  if (!rows.length) {
    return "I couldn't find any matching entries for that right now.";
  }

  const intentName = intent?.intent || '';

  // Single-row conversational sentences
  if (rows.length === 1) {
    const r = rows[0];
    if (r.failed_count !== undefined) {
      const examLabel = r.exam_name ? ` in the **${r.exam_name}**` : '';
      return `**${r.failed_count}** student${Number(r.failed_count) === 1 ? '' : 's'} scored below passing${examLabel}.`;
    }
    if (r.student_count !== undefined || r.total_students !== undefined || r.count !== undefined) {
      const val = r.student_count ?? r.total_students ?? r.count;
      return `The total count is **${Number(val).toLocaleString()}**.`;
    }
    if (intentName === 'top_students' && r.student_name) {
      const avg = r.average_marks !== undefined ? ` with an average score of **${r.average_marks}%**` : '';
      const tot = r.total_marks !== undefined && r.max_total !== undefined ? ` (${Number(r.total_marks).toLocaleString()} / ${Number(r.max_total).toLocaleString()})` : '';
      const grade = r.class_name ? ` in **${r.class_name}**` : '';
      return `**${r.student_name}** is currently first${grade}${avg}${tot}.`;
    }
    if (intentName === 'teacher_lookup' && r.teacher_name) {
      const subj = r.subject_name ? ` handles **${r.subject_name}**` : ' is on the faculty';
      const cls = r.classes_taught ? ` for ${r.classes_taught}` : '';
      return `**${r.teacher_name}**${subj}${cls}.`;
    }
    if (intentName === 'student_attendance' && r.student_name && r.attendance_percentage !== undefined) {
      return `**${r.student_name}** has **${r.attendance_percentage}%** attendance (${r.present_sessions} present out of ${r.total_sessions} sessions).`;
    }
    if (intentName === 'student_fees' && r.student_name && r.balance_due !== undefined) {
      return `**${r.student_name}** has a fee status of **${r.payment_status}**, with **${formatCurrency(r.balance_due)}** remaining out of **${formatCurrency(r.total_fee)}**.`;
    }
    if (intentName === 'teacher_attendance' && r.teacher_name && r.total_sessions_taken !== undefined) {
      return `**${r.teacher_name}** has taken **${r.total_sessions_taken}** of **${r.total_allotted_sessions}** allotted sessions (**${r.session_completion_pct}%**).`;
    }
    if (intentName === 'student_profile' && r.student_name) {
      const bits = [`**${r.student_name}**`];
      if (r.class_name) bits.push(`is in **${r.class_name}${r.section_name ? ` ${r.section_name}` : ''}**`);
      if (r.admission_number) bits.push(`(${r.admission_number})`);
      const extra = [];
      if (r.attendance_percentage !== undefined && r.attendance_percentage !== null) extra.push(`attendance is **${r.attendance_percentage}%**`);
      if (r.payment_status && r.balance_due !== undefined && r.payment_status !== '[Restricted]') {
        extra.push(`fees are **${r.payment_status}** (${formatCurrency(r.balance_due)} due)`);
      }
      return `${bits.join(' ')}${extra.length ? `, with ${extra.join(' and ')}` : ''}.`;
    }
    return `Here is what I found:\n\n${formatBullet(r)}`;
  }

  // Multi-row natural phrasing
  if (intentName === 'teacher_lookup' && intent?.entities?.isClassTeacherAsk) {
    const names = rows.map((r) => `${r.teacher_name}${r.subject_name ? ` (${r.subject_name})` : ''}`).join(', ');
    return `There isn't a single homeroom teacher assigned to that grade. The subject teachers handling it are ${names}.`;
  }

  if (intentName === 'teacher_lookup' && rows.length <= 6) {
    const names = rows.map((r) => `${r.teacher_name}${r.subject_name ? ` (${r.subject_name})` : ''}`).join(', ');
    return `The faculty members matching your question are ${names}.`;
  }

  if (intentName === 'exam_failures') {
    const examName = rows[0]?.exam_name ? ` in the **${rows[0].exam_name}**` : '';
    const sample = rows.slice(0, 6).map(formatBullet).join('\n');
    const tail = rows.length > 6 ? `\n\nYou can expand the details below to see all ${rows.length} students.` : '';
    return `**${rows.length}** students scored below passing${examName}:\n\n${sample}${tail}`;
  }

  if (intentName === 'low_attendance') {
    const sample = rows.slice(0, 6).map(formatBullet).join('\n');
    const tail = rows.length > 6 ? `\n\nYou can expand the details below to see all ${rows.length} students who may need attendance follow-up.` : '';
    return `**${rows.length}** students currently have attendance below the threshold:\n\n${sample}${tail}`;
  }

  const sample = rows.slice(0, 6).map(formatBullet).join('\n');
  const tail = rows.length > 6 ? `\n\nThere are **${rows.length}** in total — you can expand the details below to see everyone.` : '';
  return `Here is what I found:\n\n${sample}${tail}`;
}

/**
 * Generates a natural English assistant response, preferring streaming Gemini
 * when active, with OpenAI-compatible fallback and anti-refusal protection.
 */
export async function generateAssistantResponse({
  intent,
  question,
  rows,
  mode,
  openaiClient,
  activeModel,
  onProgress = () => {},
}) {
  if (!rows.length) {
    return "I couldn't find any matching entries for that right now.";
  }

  if (mode !== 'gemini' && (!openaiClient || mode !== 'openai')) {
    return buildNaturalFallbackResponse(intent, question, rows);
  }

  const sampleRows = rows.slice(0, 25);
  const userPrompt = [
    `User question: ${question}`,
    intent?.intent ? `Detected intent: ${intent.intent}` : '',
    `Total matching rows: ${rows.length}`,
    `Verified data: ${JSON.stringify(sampleRows)}`,
  ]
    .filter(Boolean)
    .join('\n');

  let emittedTokens = false;

  if (mode === 'gemini' && isGeminiConfigured()) {
    try {
      const streamed = await streamTextWithGemini({
        systemPrompt: SYNTHESIS_SYSTEM_PROMPT,
        userPrompt,
        onToken: (delta) => {
          emittedTokens = true;
          onProgress('token', { delta });
        },
      });
      if (streamed && !BOGUS_REFUSAL_RE.test(streamed)) return streamed;
      return buildNaturalFallbackResponse(intent, question, rows);
    } catch {
      if (emittedTokens) return buildNaturalFallbackResponse(intent, question, rows);
    }
  }

  if (openaiClient && !emittedTokens) {
    try {
      const stream = await openaiClient.chat.completions.create({
        model: activeModel,
        temperature: 0.2,
        stream: true,
        messages: [
          { role: 'system', content: SYNTHESIS_SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      });

      let fullText = '';
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content || '';
        if (delta) {
          emittedTokens = true;
          fullText += delta;
          onProgress('token', { delta });
        }
      }
      const trimmed = fullText.trim();
      if (trimmed && !BOGUS_REFUSAL_RE.test(trimmed)) return trimmed;
      return buildNaturalFallbackResponse(intent, question, rows);
    } catch {
      if (emittedTokens) return buildNaturalFallbackResponse(intent, question, rows);
    }
  }

  return buildNaturalFallbackResponse(intent, question, rows);
}
