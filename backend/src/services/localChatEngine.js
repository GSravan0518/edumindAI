import { getDemoSnapshot } from '../config/demoData.js';
import { computeStudentRiskProfiles } from './riskAlertService.js';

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

const MONTH_NAMES = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function validateYmd(year, month, day) {
  if (month < 1 || month > 12) {
    return { valid: false, error: `Month ${month} is not a valid calendar month. Please share a valid date.` };
  }
  const maxDays = new Date(year, month, 0).getDate();
  if (day < 1 || day > maxDays) {
    return {
      valid: false,
      error: `${MONTH_NAMES[month]} ${day}, ${year} is not a valid calendar date (${MONTH_NAMES[month]} ${year} only has ${maxDays} days). Could you please clarify which date you'd like me to check?`,
    };
  }
  return {
    valid: true,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

function parseDateInfo(text) {
  if (/\byesterday\b/i.test(text)) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return { iso: d.toISOString().slice(0, 10), invalidError: null };
  }
  if (/\btoday\b/i.test(text)) {
    return { iso: new Date().toISOString().slice(0, 10), invalidError: null };
  }

  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const check = validateYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return check.valid ? { iso: check.iso, invalidError: null } : { iso: null, invalidError: check.error };
  }

  const defaultYear = new Date().getFullYear();

  // e.g. "feb 30 2026" or "February 30"
  const mdy = text.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i);
  if (mdy && MONTHS[mdy[1].toLowerCase()]) {
    const y = mdy[3] ? Number(mdy[3]) : defaultYear;
    const m = Number(MONTHS[mdy[1].toLowerCase()]);
    const d = Number(mdy[2]);
    const check = validateYmd(y, m, d);
    return check.valid ? { iso: check.iso, invalidError: null } : { iso: null, invalidError: check.error };
  }

  // e.g. "30 feb 2026" or "30th February"
  const dmy = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:,?\s+(\d{4}))?\b/i);
  if (dmy && MONTHS[dmy[2].toLowerCase()]) {
    const y = dmy[3] ? Number(dmy[3]) : defaultYear;
    const m = Number(MONTHS[dmy[2].toLowerCase()]);
    const d = Number(dmy[1]);
    const check = validateYmd(y, m, d);
    return check.valid ? { iso: check.iso, invalidError: null } : { iso: null, invalidError: check.error };
  }
  return { iso: null, invalidError: null };
}

function extractIsoDate(text) {
  return parseDateInfo(text).iso;
}

function resolveDateWithHistory(text, history = []) {
  const direct = parseDateInfo(text);
  if (direct.invalidError || direct.iso) return direct;

  if (/\b(that day|that date|same day|the day|then|yes|yeah|sure|please|ok|okay|check it)\b/i.test(text)) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const prev = parseDateInfo(history[i].content || '');
      if (prev.iso) return prev;
    }
  }
  return { iso: null, invalidError: null };
}

function getWeekdayName(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(y, m - 1, d).getDay()];
}

function extractGradeNumber(text) {
  const m1 = text.match(/\b(?:grade|class)\s+(\d{1,2})\b/i);
  if (m1) return Number(m1[1]);
  const m2 = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:grade|class)\b/i);
  if (m2) return Number(m2[1]);
  return null;
}

function extractThreshold(text) {
  const below = text.match(/(?:below|under|less than|<)\s*(\d+(?:\.\d+)?)/i);
  if (below) return { op: '<', value: Number(below[1]) };
  const above = text.match(/(?:above|over|more than|greater than|>|at least|>=)\s*(\d+(?:\.\d+)?)/i);
  if (above) return { op: '>=', value: Number(above[1]) };
  const exact = text.match(/\b(100)\s*%/);
  if (exact) return { op: '===', value: 100 };
  return null;
}

function matchesThreshold(val, threshold) {
  if (!threshold) return true;
  if (threshold.op === '<') return val < threshold.value;
  if (threshold.op === '>=') return val >= threshold.value;
  if (threshold.op === '===') return val === threshold.value;
  return true;
}

function buildEnrichedStudents(snap) {
  const classMap = new Map(snap.classes.map((c) => [c.class_id, c.class_name]));
  const secMap = new Map(snap.sections.map((s) => [s.section_id, s.section_name]));
  const subMap = new Map(snap.subjects.map((s) => [s.subject_id, s.subject_name]));
  const feeMap = new Map(snap.studentFees.map((f) => [f.student_id, f]));

  const attAgg = new Map();
  for (const r of snap.studentAttendance) {
    if (!attAgg.has(r.student_id)) attAgg.set(r.student_id, { total: 0, present: 0, absent: 0 });
    const a = attAgg.get(r.student_id);
    a.total += 1;
    if (r.status === 'Present') a.present += 1;
    if (r.status === 'Absent') a.absent += 1;
  }

  return snap.students.map((s) => {
    const stuMarks = snap.marks
      .filter((m) => m.student_id === s.student_id)
      .map((m) => ({
        subject_name: subMap.get(m.subject_id) || `Subject #${m.subject_id}`,
        marks_obtained: m.marks_obtained,
        maximum_marks: m.maximum_marks,
      }));
    const avgMarks = stuMarks.length
      ? Number((stuMarks.reduce((acc, m) => acc + m.marks_obtained, 0) / stuMarks.length).toFixed(2))
      : null;
    const fee = feeMap.get(s.student_id);
    const att = attAgg.get(s.student_id) || { total: 0, present: 0, absent: 0 };
    const attPct = att.total ? Number(((att.present / att.total) * 100).toFixed(2)) : 0;

    return {
      ...s,
      class_name: classMap.get(s.class_id) || '',
      grade_number: s.class_id + 7,
      section_name: secMap.get(s.section_id) || '',
      marks: stuMarks,
      average_marks: avgMarks,
      total_fee: fee ? fee.total_fee : 0,
      paid_amount: fee ? fee.paid_amount : 0,
      balance_due: fee ? fee.total_fee - fee.paid_amount : 0,
      payment_status: fee ? fee.payment_status : 'N/A',
      due_date: fee ? fee.due_date : null,
      total_sessions: att.total,
      present_sessions: att.present,
      absent_sessions: att.absent,
      attendance_percentage: attPct,
    };
  });
}

function scoreEntityMatch(str, rawName) {
  const full = String(rawName || '').toLowerCase();
  const strippedFull = full.replace(/\b(dr|prof|professor|ms|mr|mrs)\.?\s+/gi, '').trim();
  const parts = strippedFull.split(/\s+/).filter((p) => p.length > 2);
  if (!parts.length) return 0;

  let matchedParts = 0;
  for (const p of parts) {
    if (new RegExp(`\\b${p}\\b`, 'i').test(str)) {
      matchedParts += 1;
    }
  }
  if (!matchedParts) return 0;
  let score = matchedParts * 2;
  if (str.includes(full) || (strippedFull && str.includes(strippedFull))) {
    score += 10;
  }
  return score;
}

function findBestEntityMatch(text, history, items, nameKey) {
  const q = text.toLowerCase();
  const bestIn = (str) => {
    let bestItem = null;
    let bestScore = 0;
    for (const item of items) {
      const score = scoreEntityMatch(str, item[nameKey]);
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }
    return bestItem ? { item: bestItem, score: bestScore, fromHistory: false } : null;
  };

  const direct = bestIn(q);
  if (direct) return direct;

  if (/\b(he|she|his|her|him|they|their|them|this student|that student|contact|parent|phone|email|fees|marks|attendance|session|sessions|allotted|alloted|taken|salary|salaries|payroll)\b/i.test(q)) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const found = bestIn((history[i].content || '').toLowerCase());
      if (found) return { ...found, fromHistory: true };
    }
  }
  return null;
}

function findEntityInTextOrHistory(text, history, items, nameKey) {
  return findBestEntityMatch(text, history, items, nameKey)?.item || null;
}

function detectSubject(text, subjects) {
  const q = text.toLowerCase();
  if (/\bmath\b/.test(q)) return subjects.find((s) => s.subject_name === 'Mathematics') || null;
  if (/\bcs\b/.test(q)) return subjects.find((s) => s.subject_name === 'Computer Science') || null;
  const sorted = [...subjects].sort((a, b) => b.subject_name.length - a.subject_name.length);
  return sorted.find((s) => q.includes(s.subject_name.toLowerCase())) || null;
}

export function hasMatchingRecordInDatabase(question) {
  const q = question.toLowerCase().trim();
  if (/adm-\d{4}-\d{3}|txn-\d+/i.test(q)) return true;
  const snap = getDemoSnapshot();
  const tokens = q.split(/[^a-z0-9@.+_-]+/i).filter((t) => t.length >= 4 && !['what', 'which', 'when', 'where', 'that', 'this', 'with', 'from', 'have', 'were', 'about', 'there', 'many', 'show', 'list', 'find', 'tell', 'give'].includes(t));
  if (!tokens.length) return false;

  const searchable = [
    ...snap.students.map((s) => `${s.student_name} ${s.parent_name} ${s.admission_number} ${s.email} ${s.contact_number}`),
    ...snap.teachers.map((t) => `${t.teacher_name} ${t.qualification} ${t.email}`),
    ...snap.payments.map((p) => `${p.transaction_reference} ${p.payment_method}`),
    ...snap.discounts.map((d) => `${d.discount_name} ${d.criteria}`),
    ...snap.feeCategories.map((c) => c.category_name),
    ...snap.leaveRequests.map((l) => l.reason),
    ...snap.studentAttendance.map((a) => a.remarks || ''),
  ]
    .join(' ')
    .toLowerCase();

  return tokens.some((t) => searchable.includes(t));
}

export function answerWithLocalEngine(question, history = []) {
  const snap = getDemoSnapshot();
  const q = question.toLowerCase().trim();
  const enrichedStudents = buildEnrichedStudents(snap);

  const gradeNum = extractGradeNumber(q);
  const threshold = extractThreshold(q);
  const isCount = /\b(how many|count|number of)\b/i.test(q);
  const wantsHighest = /\b(highest|top|best|max|maximum|rank\s*1|first|1st|topper)\b/i.test(q);
  const isSingleFirstQuery = /\b(who\s+is|who's|who)\b.*\b(first|1st|topper|top\s+student|highest|best)\b/i.test(q) && !/\btop\s+\d+\b/i.test(q);
  const wantsLowest = /\b(lowest|worst|min|minimum|weakest|bottom)\b/i.test(q);
  const wantsAverage = /\b(average|avg|mean)\b/i.test(q);
  const subject = detectSubject(q, snap.subjects);

  // 0. Check for invalid calendar dates (e.g., February 30)
  const dateCheck = resolveDateWithHistory(q, history);
  if (dateCheck.invalidError) {
    return {
      databasesUsed: [],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: dateCheck.invalidError,
    };
  }

  // 1. Specific person lookup (compare teacher vs student match score so "who is prof meera nair" never matches "Kavya Nair")
  const admMatch = q.match(/adm-\d{4}-\d{3}/i);
  const directTeacherMatch = findBestEntityMatch(q, history, snap.teachers, 'teacher_name');
  const directStudentMatch =
    (admMatch && { item: enrichedStudents.find((s) => s.admission_number.toLowerCase() === admMatch[0].toLowerCase()), score: 100, fromHistory: false }) ||
    findBestEntityMatch(q, history, enrichedStudents, 'student_name') ||
    findBestEntityMatch(q, history, enrichedStudents, 'parent_name');
  const hasTeacherCue = /\b(prof|professor|dr|teacher|teachers|faculty|salary|salaries|payroll|allotted|alloted|sessions)\b/i.test(q);
  const preferTeacher =
    Boolean(directTeacherMatch) &&
    !admMatch &&
    (!directStudentMatch?.item ||
      directTeacherMatch.score > directStudentMatch.score ||
      (directTeacherMatch.score === directStudentMatch.score && hasTeacherCue));
  const targetStudent = !preferTeacher ? directStudentMatch?.item || null : null;
  if (targetStudent) {
    if (/\b(joining|joined|join\s*date|admission\s*date)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{
          student_name: targetStudent.student_name,
          admission_number: targetStudent.admission_number,
          class_name: targetStudent.class_name,
          section_name: targetStudent.section_name,
          admission_date: targetStudent.admission_date,
        }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}** (${targetStudent.admission_number}, ${targetStudent.class_name} ${targetStudent.section_name}) joined on **${targetStudent.admission_date}**.`,
      };
    }

    if (/\b(email|mail)\b/i.test(q) && !/\b(parent|contact|phone|mobile)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{ student_name: targetStudent.student_name, admission_number: targetStudent.admission_number, email: targetStudent.email }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}**'s email is **${targetStudent.email}**.`,
      };
    }

    if (/\b(dob|birth|birthday|date of birth)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{ student_name: targetStudent.student_name, date_of_birth: targetStudent.date_of_birth }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}**'s date of birth is **${targetStudent.date_of_birth}**.`,
      };
    }

    if (/\b(contact|phone|mobile|number)\b/i.test(q) && !/\b(admission)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{ student_name: targetStudent.student_name, parent_name: targetStudent.parent_name, contact_number: targetStudent.contact_number }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}**'s contact number is **${targetStudent.contact_number}** (Parent: ${targetStudent.parent_name}).`,
      };
    }

    if (/\b(parent|father|mother|guardian)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{ student_name: targetStudent.student_name, parent_name: targetStudent.parent_name, contact_number: targetStudent.contact_number }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}**'s parent is **${targetStudent.parent_name}** (Contact: **${targetStudent.contact_number}**).`,
      };
    }

    if (/\b(gender|section|class|grade)\b/i.test(q) && !/\b(mark|marks|score|scores|exam|subject|fee|fees|attend|absent|present)\b/i.test(q)) {
      return {
        databasesUsed: ['academic'],
        rowCount: 1,
        data: [{ student_name: targetStudent.student_name, gender: targetStudent.gender, class_name: targetStudent.class_name, section_name: targetStudent.section_name }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}** (${targetStudent.gender}) is in **${targetStudent.class_name} ${targetStudent.section_name}**.`,
      };
    }

    if (/\b(mark|marks|score|scores|exam|grade|subject)\b/i.test(q)) {
      const filteredMarks = subject
        ? targetStudent.marks.filter((m) => m.subject_name === subject.subject_name)
        : targetStudent.marks;
      const bullets = filteredMarks.map((m) => `- **${m.subject_name}**: ${m.marks_obtained}/${m.maximum_marks}`);
      return {
        databasesUsed: ['academic'],
        rowCount: filteredMarks.length,
        data: filteredMarks.map((m) => ({ student_name: targetStudent.student_name, ...m })),
        chart: filteredMarks.length > 1 ? { type: 'bar', title: `${targetStudent.student_name} Marks`, xKey: 'subject_name', yKeys: ['marks_obtained'] } : { type: 'none' },
        answer: filteredMarks.length
          ? `Here are **${targetStudent.student_name}**'s exam marks (Average: **${targetStudent.average_marks}**):\n\n${bullets.join('\n')}`
          : `I couldn't find any marks for **${targetStudent.student_name}** in ${subject?.subject_name || 'that subject'}.`,
      };
    }

    if (/\b(fee|fees|paid|pending|overdue|balance|due|payment)\b/i.test(q)) {
      return {
        databasesUsed: ['academic', 'finance'],
        rowCount: 1,
        data: [{
          student_name: targetStudent.student_name,
          class_name: targetStudent.class_name,
          total_fee: targetStudent.total_fee,
          paid_amount: targetStudent.paid_amount,
          balance_due: targetStudent.balance_due,
          payment_status: targetStudent.payment_status,
          due_date: targetStudent.due_date,
        }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}** (${targetStudent.class_name}) has a fee status of **${targetStudent.payment_status}**:\n\n- Total Fee: **$${targetStudent.total_fee.toLocaleString()}**\n- Paid: **$${targetStudent.paid_amount.toLocaleString()}**\n- Balance Due: **$${targetStudent.balance_due.toLocaleString()}** (Due: ${targetStudent.due_date})`,
      };
    }

    if (/\b(attend[ae]?n?c?e?|attandance|absent|present|session)\b/i.test(q)) {
      return {
        databasesUsed: ['academic', 'attendance'],
        rowCount: 1,
        data: [{
          student_name: targetStudent.student_name,
          class_name: targetStudent.class_name,
          attendance_percentage: targetStudent.attendance_percentage,
          present_sessions: targetStudent.present_sessions,
          total_sessions: targetStudent.total_sessions,
        }],
        chart: { type: 'none' },
        answer: `**${targetStudent.student_name}** (${targetStudent.class_name}) has **${targetStudent.attendance_percentage}%** attendance (${targetStudent.present_sessions} present out of ${targetStudent.total_sessions} sessions).`,
      };
    }

    // Full student overview
    const marksText = targetStudent.marks.map((m) => `${m.subject_name}: ${m.marks_obtained}/${m.maximum_marks}`).join(', ');
    return {
      databasesUsed: ['academic', 'finance', 'attendance'],
      rowCount: 1,
      data: [targetStudent],
      chart: { type: 'none' },
      answer: `Here is **${targetStudent.student_name}**'s summary (${targetStudent.class_name} ${targetStudent.section_name}, ${targetStudent.admission_number}):\n\n- **Marks**: ${marksText || 'None recorded'} (Avg: **${targetStudent.average_marks ?? 'N/A'}**)\n- **Attendance**: **${targetStudent.attendance_percentage}%** (${targetStudent.present_sessions}/${targetStudent.total_sessions} sessions)\n- **Fees**: **${targetStudent.payment_status}** — Paid $${targetStudent.paid_amount.toLocaleString()} of $${targetStudent.total_fee.toLocaleString()} (Balance Due: **$${targetStudent.balance_due.toLocaleString()}**)\n- **Parent**: ${targetStudent.parent_name} (${targetStudent.contact_number})`,
    };
  }

  // 2. Teachers / Faculty (profile, sessions allotted/taken, or salary)
  const subMap = new Map(snap.subjects.map((s) => [s.subject_id, s.subject_name]));
  const classMap = new Map(snap.classes.map((c) => [c.class_id, c.class_name]));
  const targetTeacher = findEntityInTextOrHistory(q, history, snap.teachers, 'teacher_name');
  const wantsFacultySessions = /\b(session|sessions|allotted|alloted|taken|workload)\b/i.test(q);
  const wantsFacultySalary = /\b(salary|salaries|payroll)\b/i.test(q);

  if (wantsFacultySalary) {
    const tMap = new Map(snap.teachers.map((t) => [t.teacher_id, t]));
    const onlyDue = /\b(due|dues|pending|unpaid|overdue|partial)\b/i.test(q);
    const rows = snap.facultySalaries
      .filter((s) => !targetTeacher || s.teacher_id === targetTeacher.teacher_id)
      .filter((s) => !onlyDue || s.salary_due > 0)
      .map((s) => ({
        ...s,
        teacher_name: tMap.get(s.teacher_id)?.teacher_name || `Teacher #${s.teacher_id}`,
        qualification: tMap.get(s.teacher_id)?.qualification || '',
      }));
    const bullets = rows.slice(0, 6).map(
      (r) => `- **${r.teacher_name}** · Month: **${r.salary_month}** · Paid: **$${r.paid_amount.toLocaleString()}** · Due: **$${r.salary_due.toLocaleString()}** (${r.payment_status})`
    );
    return {
      databasesUsed: ['academic', 'finance'],
      rowCount: rows.length,
      data: rows,
      chart: rows.length > 1 ? { type: 'bar', title: 'Faculty Salary Paid vs Due', xKey: 'teacher_name', yKeys: ['paid_amount', 'salary_due'] } : { type: 'none' },
      answer: rows.length
        ? `Here ${rows.length === 1 ? 'is' : 'are'} the faculty salary details (${rows.length} ${rows.length === 1 ? 'record' : 'records'}):\n\n${bullets.join('\n')}`
        : 'No matching faculty salary records found.',
    };
  }

  if (targetTeacher || /\b(teacher|teachers|faculty|who teaches)\b/i.test(q)) {
    if (wantsFacultySessions || (/\battendance\b/i.test(q) && (targetTeacher || /\b(teacher|teachers|faculty)\b/i.test(q)))) {
      const attMap = new Map(snap.teacherAttendance.map((a) => [a.teacher_id, a]));
      const rows = snap.teachers
        .filter((t) => !targetTeacher || t.teacher_id === targetTeacher.teacher_id)
        .map((t) => {
          const att = attMap.get(t.teacher_id) || { days_recorded: 0, days_present: 0, total_allotted_sessions: 0, total_sessions_taken: 0, session_completion_pct: 0 };
          return { teacher_id: t.teacher_id, teacher_name: t.teacher_name, qualification: t.qualification, ...att };
        });
      const bullets = rows.slice(0, 6).map(
        (r) => `- **${r.teacher_name}** (${r.qualification}) · Allotted: **${r.total_allotted_sessions}** · Taken: **${r.total_sessions_taken}** (${r.session_completion_pct}%)`
      );
      return {
        databasesUsed: ['academic', 'attendance'],
        rowCount: rows.length,
        data: rows,
        chart: rows.length > 1 ? { type: 'bar', title: 'Faculty Sessions: Taken vs Allotted', xKey: 'teacher_name', yKeys: ['total_sessions_taken', 'total_allotted_sessions'] } : { type: 'none' },
        answer: rows.length === 1
          ? `**${rows[0].teacher_name}** has **${rows[0].total_allotted_sessions}** allotted sessions and has taken **${rows[0].total_sessions_taken}** sessions (**${rows[0].session_completion_pct}%** completion across ${rows[0].days_recorded} days).`
          : `Here are the faculty session details (${rows.length} teachers):\n\n${bullets.join('\n')}`,
      };
    }

    const teacherRows = snap.teachers
      .filter((t) => !targetTeacher || t.teacher_id === targetTeacher.teacher_id)
      .map((t) => {
        const assigned = snap.teacherSubjects.filter((ts) => ts.teacher_id === t.teacher_id);
        return {
          ...t,
          subjects: [...new Set(assigned.map((a) => subMap.get(a.subject_id)).filter(Boolean))].join(', '),
          classes: [...new Set(assigned.map((a) => classMap.get(a.class_id)).filter(Boolean))].join(', '),
        };
      })
      .filter((t) => !subject || t.subjects.toLowerCase().includes(subject.subject_name.toLowerCase()))
      .filter((t) => !gradeNum || t.classes.toLowerCase().includes(`grade ${gradeNum}`));

    if (!teacherRows.length) {
      return { databasesUsed: ['academic'], rowCount: 0, data: [], chart: { type: 'none' }, answer: 'No matching teachers were found in the school records.' };
    }
    const bullets = teacherRows.map(
      (t) => `- **${t.teacher_name}** (${t.qualification}) — Teaches **${t.subjects || 'General'}** (${t.classes || 'All'}) · ${t.email}`
    );
    return {
      databasesUsed: ['academic'],
      rowCount: teacherRows.length,
      data: teacherRows,
      chart: { type: 'none' },
      answer: isCount
        ? `There ${teacherRows.length === 1 ? 'is' : 'are'} **${teacherRows.length}** matching ${teacherRows.length === 1 ? 'teacher' : 'teachers'}:\n\n${bullets.join('\n')}`
        : `Here ${teacherRows.length === 1 ? 'is' : 'are'} the teacher details:\n\n${bullets.join('\n')}`,
    };
  }

  // 3. Risk & Alerts
  if (/\b(risk|critical|at risk|alert|alerts)\b/i.test(q)) {
    const stuRows = enrichedStudents.map((s) => ({ student_id: s.student_id, student_name: s.student_name, class_name: s.class_name, section_name: s.section_name, admission_number: s.admission_number, parent_name: s.parent_name, contact_number: s.contact_number }));
    const markRows = snap.marks.map((m) => ({ student_id: m.student_id, marks_obtained: m.marks_obtained, subject_name: subMap.get(m.subject_id) || '' }));
    const feeRows = snap.studentFees.map((f) => ({ student_id: f.student_id, total_fee: f.total_fee, paid_amount: f.paid_amount, balance_due: f.total_fee - f.paid_amount, payment_status: f.payment_status }));
    const attRows = enrichedStudents.map((s) => ({ student_id: s.student_id, attendance_percentage: s.attendance_percentage }));
    const { summary, alerts } = computeStudentRiskProfiles(stuRows, markRows, feeRows, attRows);
    const filtered = /\bcritical\b/i.test(q) ? alerts.filter((a) => a.risk_level === 'Critical') : /\bhigh\b/i.test(q) ? alerts.filter((a) => a.risk_level === 'High') : alerts.filter((a) => a.risk_score > 0);
    const bullets = filtered.slice(0, 6).map((a) => `- **${a.student_name}** (${a.class_name}) · Risk: **${a.risk_level}** (Score: ${a.risk_score}) — ${a.factors.join('; ')}`);
    return {
      databasesUsed: ['academic', 'finance', 'attendance'],
      rowCount: filtered.length,
      data: filtered,
      chart: { type: 'none' },
      answer: `Out of **${summary.totalEvaluated}** students, **${summary.critical}** are Critical risk and **${summary.high}** are High risk:\n\n${bullets.join('\n')}`,
    };
  }

  // 4. Leave requests
  if (/\bleave\b/i.test(q)) {
    const sName = new Map(snap.students.map((s) => [s.student_id, s.student_name]));
    const tName = new Map(snap.teachers.map((t) => [t.teacher_id, t.teacher_name]));
    const statusFilter = /\bpending\b/i.test(q) ? 'Pending' : /\bapproved\b/i.test(q) ? 'Approved' : /\brejected\b/i.test(q) ? 'Rejected' : null;
    const rows = snap.leaveRequests
      .map((l) => ({
        ...l,
        applicant_name: l.applicant_type === 'Student' ? sName.get(l.student_id) : tName.get(l.teacher_id),
      }))
      .filter((l) => !statusFilter || l.status === statusFilter);
    const bullets = rows.map((l) => `- **${l.applicant_name}** (${l.applicant_type}) · ${l.start_date} to ${l.end_date} · **${l.status}** (${l.reason})`);
    return {
      databasesUsed: ['academic', 'attendance'],
      rowCount: rows.length,
      data: rows,
      chart: { type: 'none' },
      answer: rows.length ? `Found **${rows.length}** leave request(s):\n\n${bullets.join('\n')}` : 'No matching leave requests found.',
    };
  }

  // 5. Discounts / Subjects / Exams / Classes / Payments metadata
  if (/\bdiscount/i.test(q)) {
    const bullets = snap.discounts.map((d) => `- **${d.discount_name}**: ${d.discount_type === 'Percentage' ? `${d.discount_value}%` : `$${d.discount_value}`} off (${d.criteria})`);
    return { databasesUsed: ['finance'], rowCount: snap.discounts.length, data: snap.discounts, chart: { type: 'none' }, answer: `Available fee discounts:\n\n${bullets.join('\n')}` };
  }
  if (/\bpayments?\b/i.test(q) || /txn-\d+/i.test(q)) {
    const txnMatch = q.match(/txn-\d+/i);
    const methodFilter = /\bupi\b/i.test(q) ? 'UPI' : /\bcard\b/i.test(q) ? 'Card' : /\bbank/i.test(q) ? 'Bank Transfer' : /\bcash\b/i.test(q) ? 'Cash' : null;
    const feeToStu = new Map(snap.studentFees.map((f) => [f.fee_id, f.student_id]));
    const stuName = new Map(snap.students.map((s) => [s.student_id, s.student_name]));
    const rows = snap.payments
      .map((p) => ({ ...p, student_name: stuName.get(feeToStu.get(p.fee_id)) || `Fee #${p.fee_id}` }))
      .filter((p) => !txnMatch || p.transaction_reference.toLowerCase() === txnMatch[0].toLowerCase())
      .filter((p) => !methodFilter || p.payment_method === methodFilter);
    if (!/\b(status|pending|overdue|due|unpaid)\b/i.test(q) || txnMatch || methodFilter) {
      const total = rows.reduce((a, p) => a + p.amount_paid, 0);
      const bullets = rows.slice(0, 6).map((p) => `- **${p.student_name}** · $${p.amount_paid.toLocaleString()} via **${p.payment_method}** (${p.payment_date}, ${p.transaction_reference})`);
      return {
        databasesUsed: ['academic', 'finance'],
        rowCount: rows.length,
        data: rows,
        chart: { type: 'none' },
        answer: rows.length
          ? `Found **${rows.length}** payment(s) totaling **$${total.toLocaleString()}**:\n\n${bullets.join('\n')}`
          : 'No matching payments found.',
      };
    }
  }
  if (/\b(fee\s+structures?|fee\s+categor|tuition|lab\s*&\s*tech)/i.test(q)) {
    const catMap = new Map(snap.feeCategories.map((c) => [c.category_id, c.category_name]));
    const rows = snap.feeStructures
      .map((fs) => ({
        ...fs,
        class_name: classMap.get(fs.class_id) || '',
        category_name: catMap.get(fs.category_id) || '',
      }))
      .filter((fs) => !gradeNum || fs.class_id + 7 === gradeNum);
    const bullets = rows.map((fs) => `- **${fs.class_name}** · ${fs.category_name}: **$${fs.amount.toLocaleString()}** (${fs.academic_year})`);
    return {
      databasesUsed: ['academic', 'finance'],
      rowCount: rows.length,
      data: rows,
      chart: { type: 'none' },
      answer: `Fee structures:\n\n${bullets.join('\n')}`,
    };
  }
  if (/\bsubjects?\b/i.test(q) && !/\b(mark|score|highest|lowest|average|below|above)\b/i.test(q)) {
    const bullets = snap.subjects.map((s) => `- **${s.subject_name}**`);
    return { databasesUsed: ['academic'], rowCount: snap.subjects.length, data: snap.subjects, chart: { type: 'none' }, answer: `There are **${snap.subjects.length}** subjects taught:\n\n${bullets.join('\n')}` };
  }
  if (/\bexams?\b/i.test(q) && !/\b(mark|score|highest|lowest|average)\b/i.test(q)) {
    const bullets = snap.exams.map((e) => `- **${e.exam_name}** (${e.academic_year})`);
    return { databasesUsed: ['academic'], rowCount: snap.exams.length, data: snap.exams, chart: { type: 'none' }, answer: `Scheduled exams:\n\n${bullets.join('\n')}` };
  }
  if (/\bclasses\b/i.test(q) && !/\b(student|fee|attendance|mark)\b/i.test(q)) {
    const bullets = snap.classes.map((c) => {
      const count = snap.students.filter((s) => s.class_id === c.class_id).length;
      return `- **${c.class_name}** (${count} students)`;
    });
    return { databasesUsed: ['academic'], rowCount: snap.classes.length, data: snap.classes, chart: { type: 'none' }, answer: `There are **${snap.classes.length}** classes:\n\n${bullets.join('\n')}` };
  }

  // 6. Multi-criteria / Attendance / Fees / Marks / Students filtering
  const sectionMatch = q.match(/\bsection\s+([ab])\b/i);
  const sectionFilter = sectionMatch ? sectionMatch[1].toUpperCase() : null;
  let pool = enrichedStudents
    .filter((s) => !gradeNum || s.grade_number === gradeNum)
    .filter((s) => !sectionFilter || s.section_name === sectionFilter);
  const admDate = extractIsoDate(q);
  if (admDate && /\b(join|joined|admit|admitted|admission|enroll|enrolled)\b/i.test(q)) {
    pool = pool.filter((s) => s.admission_date === admDate);
  }
  if (/\bfemale\b|\bgirls?\b/i.test(q)) pool = pool.filter((s) => s.gender === 'Female');
  if (/\bmale\b|\bboys?\b/i.test(q)) pool = pool.filter((s) => s.gender === 'Male');

  const mentionsAtt = /\b(attend[ae]?n?c?e?|attandance|absent|present|late|excused)\b/i.test(q);
  const mentionsFee = /\b(fee|fees|paid|pending|overdue|unpaid|due|balance|collection|revenue)\b/i.test(q);
  const mentionsMarks = /\b(mark|marks|score|scores|scored|top|average)\b/i.test(q) || Boolean(subject);

  // 5b. "Was everyone present that day?" yes/no conversational check
  const isEveryonePresentQuery =
    /\b(everyone|everybody|all\s+students|all)\b.*\bpresent\b|\bpresent\b.*\b(everyone|everybody|all)\b/i.test(q);
  if (isEveryonePresentQuery) {
    const targetDate = dateCheck.iso;
    if (!targetDate) {
      return {
        databasesUsed: ['attendance'],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        answer: 'Which date are you asking about? Please share a date (for example, `2026-12-25`) and I will check if everyone was present.',
      };
    }

    const sessMap = new Map(snap.attendanceSessions.map((s) => [s.session_id, s]));
    const stuMap = new Map(enrichedStudents.map((s) => [s.student_id, s]));
    const dayRows = snap.studentAttendance
      .map((r) => {
        const sess = sessMap.get(r.session_id);
        const stu = stuMap.get(r.student_id);
        if (!sess || !stu || sess.attendance_date !== targetDate) return null;
        if (gradeNum && stu.grade_number !== gradeNum) return null;
        return { student_name: stu.student_name, class_name: stu.class_name, status: r.status };
      })
      .filter(Boolean);

    if (!dayRows.length) {
      return {
        databasesUsed: ['attendance'],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        answer: `No attendance sessions were recorded${gradeNum ? ` for Grade ${gradeNum}` : ''} on **${targetDate}**.`,
      };
    }

    const absentList = dayRows.filter((r) => r.status === 'Absent');
    const lateList = dayRows.filter((r) => r.status === 'Late');
    const presentCount = dayRows.filter((r) => r.status === 'Present').length;
    const scope = gradeNum ? ` in **Grade ${gradeNum}**` : '';

    if (absentList.length === 0 && lateList.length === 0) {
      return {
        databasesUsed: ['academic', 'attendance'],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        answer: `Yes, all **${dayRows.length}** students${scope} were present on **${targetDate}**.`,
      };
    }

    const absentNames = absentList.slice(0, 5).map((r) => r.student_name).join(', ');
    const moreAbsent = absentList.length > 5 ? ` and ${absentList.length - 5} more` : '';
    return {
      databasesUsed: ['academic', 'attendance'],
      rowCount: absentList.length,
      data: absentList,
      chart: { type: 'none' },
      answer: `No, not everyone was present${scope} on **${targetDate}**. Out of **${dayRows.length}** students, **${presentCount}** were present${absentList.length ? `, **${absentList.length}** were absent (${absentNames}${moreAbsent})` : ''}${lateList.length ? `, and **${lateList.length}** were late` : ''}.`,
    };
  }

  // 5c. Date-specific attendance (e.g. "how many students were absent yesterday" or "absent on August 2, 2026 in 10th grade")
  const queryDate = dateCheck.iso;
  if (mentionsAtt && queryDate && !/\b(join|joined|admit|admitted|admission|enroll|enrolled)\b/i.test(q)) {
    const statusWanted = /\babsent\b/i.test(q) ? 'Absent' : /\bpresent\b/i.test(q) ? 'Present' : /\blate\b/i.test(q) ? 'Late' : /\bexcused\b/i.test(q) ? 'Excused' : null;
    const sessMap = new Map(snap.attendanceSessions.map((s) => [s.session_id, s]));
    const stuMap = new Map(enrichedStudents.map((s) => [s.student_id, s]));
    const rows = snap.studentAttendance
      .map((r) => {
        const sess = sessMap.get(r.session_id);
        const stu = stuMap.get(r.student_id);
        if (!sess || !stu || sess.attendance_date !== queryDate) return null;
        if (gradeNum && stu.grade_number !== gradeNum) return null;
        if (statusWanted && r.status !== statusWanted) return null;
        return {
          student_id: stu.student_id,
          student_name: stu.student_name,
          class_name: stu.class_name,
          section_name: stu.section_name,
          attendance_date: sess.attendance_date,
          status: r.status,
          remarks: r.remarks || '',
        };
      })
      .filter(Boolean);

    const scopeText = `${gradeNum ? ` in Grade ${gradeNum}` : ''} on **${queryDate}**`;
    if (!rows.length) {
      const sessionsOnDate = snap.attendanceSessions.filter((s) => s.attendance_date === queryDate);
      if (!sessionsOnDate.length) {
        const dayName = getWeekdayName(queryDate);
        const latestDate = snap.attendanceSessions.reduce(
          (max, s) => (s.attendance_date > max ? s.attendance_date : max),
          ''
        );
        if (dayName === 'Saturday' || dayName === 'Sunday') {
          return {
            databasesUsed: ['attendance'],
            rowCount: 0,
            data: [],
            chart: { type: 'none' },
            answer: `**${queryDate}** was a **${dayName}**, so no classes were held that day.${latestDate ? ` The most recent school day on record is **${latestDate}** — would you like me to check attendance for that day?` : ''}`,
          };
        }
        return {
          databasesUsed: ['attendance'],
          rowCount: 0,
          data: [],
          chart: { type: 'none' },
          answer: `No attendance has been recorded${gradeNum ? ` for Grade ${gradeNum}` : ''} on **${queryDate}** (${dayName}).${latestDate ? ` The latest attendance in our records is from **${latestDate}** — would you like me to check that day instead?` : ''}`,
        };
      }
      return {
        databasesUsed: ['academic', 'attendance'],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        answer: `Good news — nobody was marked ${statusWanted ? statusWanted.toLowerCase() : 'missing'}${scopeText}.`,
      };
    }

    const bullets = rows.slice(0, 6).map(
      (r) => `- **${r.student_name}** (${r.class_name} ${r.section_name}) · **${r.status}**${r.remarks ? ` (${r.remarks})` : ''}`
    );
    return {
      databasesUsed: ['academic', 'attendance'],
      rowCount: rows.length,
      data: rows,
      chart: { type: 'none' },
      answer: rows.length === 1
        ? `Only **1** student was ${statusWanted ? statusWanted.toLowerCase() : 'recorded'}${scopeText}: **${rows[0].student_name}** (${rows[0].class_name} ${rows[0].section_name})${rows[0].remarks ? ` — ${rows[0].remarks}` : ''}.`
        : `${rows.length} students were ${statusWanted ? statusWanted.toLowerCase() : 'recorded'}${scopeText}:\n\n${bullets.join('\n')}${rows.length > 6 ? `\n\nYou can expand the table below to see all ${rows.length} students.` : ''}`,
    };
  }

  const dbs = new Set(['academic']);
  if (mentionsAtt) dbs.add('attendance');
  if (mentionsFee) dbs.add('finance');

  // Apply attendance threshold
  if (mentionsAtt && threshold) {
    pool = pool.filter((s) => matchesThreshold(s.attendance_percentage, threshold));
  }

  // Apply fee status filters
  if (mentionsFee) {
    if (/\b(pending|overdue|unpaid|due)\b/i.test(q)) {
      pool = pool.filter((s) => ['Pending', 'Partial', 'Overdue'].includes(s.payment_status));
    } else if (/\bpaid\b/i.test(q) && !/\bunpaid\b/i.test(q)) {
      pool = pool.filter((s) => s.payment_status === 'Paid');
    }
  }

  // Apply subject/marks filters
  if (mentionsMarks) {
    if (subject) {
      pool = pool
        .map((s) => {
          const m = s.marks.find((x) => x.subject_name === subject.subject_name);
          return m ? { ...s, subject_name: subject.subject_name, marks_obtained: m.marks_obtained } : null;
        })
        .filter(Boolean);
      if (threshold && !mentionsAtt) {
        pool = pool.filter((s) => matchesThreshold(s.marks_obtained, threshold));
      }
    } else if (threshold && !mentionsAtt) {
      pool = pool.filter((s) => s.average_marks !== null && matchesThreshold(s.average_marks, threshold));
    }
  }

  // Handle "total / average" aggregations
  if (wantsAverage && mentionsAtt && !wantsHighest && !wantsLowest) {
    const avg = pool.length ? (pool.reduce((a, b) => a + b.attendance_percentage, 0) / pool.length).toFixed(2) : 0;
    return {
      databasesUsed: [...dbs],
      rowCount: pool.length,
      data: pool,
      chart: { type: 'bar', title: gradeNum ? `Grade ${gradeNum} Attendance` : 'Student Attendance', xKey: 'student_name', yKeys: ['attendance_percentage'] },
      answer: `The average attendance${gradeNum ? ` for Grade ${gradeNum}` : ''} across **${pool.length}** students is **${avg}%**.`,
    };
  }

  if (wantsAverage && mentionsMarks && !wantsHighest && !wantsLowest) {
    const vals = pool.map((s) => (subject ? s.marks_obtained : s.average_marks)).filter((v) => v !== null && v !== undefined);
    const avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : 0;
    return {
      databasesUsed: [...dbs],
      rowCount: pool.length,
      data: pool,
      chart: { type: 'none' },
      answer: `The average ${subject ? subject.subject_name : 'overall'} score${gradeNum ? ` in Grade ${gradeNum}` : ''} is **${avg}** across ${vals.length} student(s).`,
    };
  }

  if (mentionsFee && (/\btotal\b|\bcollection\b|\brevenue\b|\bsum\b/i.test(q) || /\bby class\b|\bby grade\b/i.test(q))) {
    const totalBilled = pool.reduce((a, s) => a + s.total_fee, 0);
    const totalPaid = pool.reduce((a, s) => a + s.paid_amount, 0);
    const totalPending = totalBilled - totalPaid;
    return {
      databasesUsed: [...dbs],
      rowCount: pool.length,
      data: pool.map((s) => ({ student_name: s.student_name, class_name: s.class_name, total_fee: s.total_fee, paid_amount: s.paid_amount, balance_due: s.balance_due, payment_status: s.payment_status })),
      chart: { type: 'bar', title: 'Fee Collection vs Balance Due', xKey: 'student_name', yKeys: ['paid_amount', 'balance_due'] },
      answer: `Fee summary${gradeNum ? ` for Grade ${gradeNum}` : ''} (${pool.length} students):\n\n- Total Billed: **$${totalBilled.toLocaleString()}**\n- Total Collected: **$${totalPaid.toLocaleString()}**\n- Total Pending: **$${totalPending.toLocaleString()}**`,
    };
  }

  // Sorting for highest / lowest / top N
  const topNMatch = q.match(/\btop\s+(\d+)\b/i);
  const topN = topNMatch ? Number(topNMatch[1]) : null;
  if (wantsHighest || wantsLowest || topN) {
    const metric = mentionsAtt
      ? 'attendance_percentage'
      : mentionsFee
        ? 'balance_due'
        : subject
          ? 'marks_obtained'
          : 'average_marks';
    pool = [...pool]
      .filter((s) => s[metric] !== null && s[metric] !== undefined)
      .sort((a, b) => (wantsLowest ? a[metric] - b[metric] : b[metric] - a[metric]));
    if (topN) pool = pool.slice(0, topN);
    else if (isSingleFirstQuery && pool.length) {
      const top = pool[0];
      const metricLabel = subject ? `${subject.subject_name} score` : mentionsAtt ? 'attendance' : 'average score';
      const metricVal = metric === 'attendance_percentage' ? `${top[metric]}%` : `${top[metric]}`;
      return {
        databasesUsed: [...dbs],
        rowCount: 1,
        data: [top],
        chart: { type: 'none' },
        answer: gradeNum
          ? `**${top.student_name}** (${top.class_name} ${top.section_name}) is first in **Grade ${gradeNum}** with an ${metricLabel} of **${metricVal}**.`
          : `**${top.student_name}** (${top.class_name} ${top.section_name}) is currently first overall with an ${metricLabel} of **${metricVal}**. Let me know if you'd like to check a specific grade (Grades 8–12).`,
      };
    } else if (wantsHighest || wantsLowest) pool = pool.slice(0, 3);
  }

  if (!pool.length) {
    return {
      databasesUsed: [...dbs],
      rowCount: 0,
      data: [],
      chart: { type: 'none' },
      answer: isCount
        ? 'There are **0** matching records in the school databases.'
        : "I checked the school databases, and I couldn't find any matching records.",
    };
  }

  const formatLine = (s) => {
    const details = [];
    if (subject && s.marks_obtained !== undefined) details.push(`${subject.subject_name}: **${s.marks_obtained}/100**`);
    else if (mentionsMarks && s.average_marks !== null) details.push(`Avg Marks: **${s.average_marks}**`);
    if (mentionsAtt) details.push(`Attendance: **${s.attendance_percentage}%**`);
    if (mentionsFee) details.push(`Fees: **${s.payment_status}** (Balance: **$${s.balance_due.toLocaleString()}**)`);
    return `- **${s.student_name}** (${s.class_name} ${s.section_name})${details.length ? ` · ${details.join(' · ')}` : ''}`;
  };

  const shown = pool.slice(0, 6);
  const bullets = shown.map(formatLine).join('\n');
  const lead = isCount
    ? `There ${pool.length === 1 ? 'is' : 'are'} **${pool.length}** matching ${pool.length === 1 ? 'student' : 'students'}:`
    : pool.length <= 6
      ? `Here is what I found (${pool.length} ${pool.length === 1 ? 'record' : 'records'}):`
      : `I found **${pool.length}** matching records. Here are the first ${shown.length}:`;

  const chart =
    mentionsAtt && pool.length > 1
      ? { type: 'bar', title: gradeNum ? `Grade ${gradeNum} Attendance` : 'Attendance %', xKey: 'student_name', yKeys: ['attendance_percentage'] }
      : mentionsFee && pool.length > 1
        ? { type: 'bar', title: 'Fee Balance Due', xKey: 'student_name', yKeys: ['balance_due', 'paid_amount'] }
        : mentionsMarks && pool.length > 1
          ? { type: 'bar', title: subject ? `${subject.subject_name} Marks` : 'Average Marks', xKey: 'student_name', yKeys: [subject ? 'marks_obtained' : 'average_marks'] }
          : { type: 'none' };

  return {
    databasesUsed: [...dbs],
    rowCount: pool.length,
    data: pool,
    chart,
    answer: pool.length > 6 ? `${lead}\n\n${bullets}\n\nExpand **View table & chart** below to see all ${pool.length} records.` : `${lead}\n\n${bullets}`,
  };
}
