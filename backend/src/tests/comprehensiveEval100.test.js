import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIntent, normalizeQueryText } from '../services/intentDetector.js';
import { buildPlanFromIntent } from '../services/aiService.js';
import { validateSql } from '../services/sqlValidator.js';
import { executeQueryPlan, combineMultiDbResults } from '../services/queryOrchestrator.js';
import { executeRegisteredTool } from '../services/agentToolRegistry.js';
import { verifyAgentResult } from '../services/agentVerifier.js';
import { checkEnglishOnly, applyRoleMasking } from '../services/securityGuard.js';
import { getAgentMemory, updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';
import { answerWithLocalEngine } from '../services/localChatEngine.js';

const DIR = {
  students: [
    { student_id: 1, admission_number: 'ADM-2024-0001', student_name: 'Ananya Iyer' },
    { student_id: 2, admission_number: 'ADM-2024-0002', student_name: 'Vivaan Mehta' },
    { student_id: 3, admission_number: 'ADM-2024-0003', student_name: 'Aarav Sharma' },
    { student_id: 12, admission_number: 'ADM-2022-0012', student_name: 'Kabir Patel' },
    { student_id: 50, admission_number: 'ADM-2024-0050', student_name: 'Tanya Lin' },
    { student_id: 51, admission_number: 'ADM-2024-0051', student_name: 'Tanya Siddiqui' },
  ],
  teachers: [
    { teacher_id: 1, teacher_name: 'Dr. Kavita Rao' },
    { teacher_id: 2, teacher_name: 'Ms. Priya Kapoor' },
    { teacher_id: 12, teacher_name: 'Mr. Lucas Bennett' },
  ],
};

// 1. Simple factual & paraphrased questions (12 cases)
const SIMPLE_FACTUAL = [
  ['Who is the topper in Class 10?', 'top_students', { gradeNumber: '10' }],
  ['Who is 1st in 10th?', 'top_students', { gradeNumber: '10' }],
  ['Show top 5 students', 'top_students', { limit: 5 }],
  ['Who scored highest in Mathematics?', 'top_students', { subject: 'Mathematics' }],
  ['How many students failed last exam?', 'exam_failures', {}],
  ['Compare the last two examinations.', 'exam_comparison', {}],
  ['Show timetable for Grade 10', 'timetable_lookup', { gradeNumber: '10' }],
  ['Show overdue library books', 'library_lookup', { onlyOverdue: true }],
  ['Show pending assignments', 'assignment_lookup', { onlyPending: true }],
  ['Show school transport routes', 'transport_lookup', {}],
  ['Show upcoming school events', 'events_lookup', {}],
  ['Show leave requests', 'leave_requests', {}],
];

for (const [q, expectedIntent, expectedEntities] of SIMPLE_FACTUAL) {
  test(`1. Factual intent: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
    for (const [k, v] of Object.entries(expectedEntities)) {
      assert.equal(res.entities?.[k], v);
    }
  });
}

// 2. Attendance phrasing consistency & variations (12 cases)
const ATTENDANCE_CASES = [
  ['How many students are absent?', 'absent_students'],
  ['Show absent students.', 'absent_students'],
  ['Who did not attend today?', 'absent_students'],
  ['List students with attendance marked absent.', 'absent_students'],
  ['Who missed class yesterday?', 'absent_students'],
  ['How many students presented on last friday?', 'present_students'],
  ['Show students below 75% attendance.', 'attendance_summary'],
  ['Show me students who are not coming regularly.', 'low_attendance'],
  ['Which student has the least attendance in 10th grade?', 'attendance_summary'],
  ['Which day has the least attendance?', 'attendance_summary'],
  ['Which department has the highest absences?', 'attendance_summary'],
  ['Was everyone present yesterday?', 'daily_attendance_check'],
];

for (const [q, expectedIntent] of ATTENDANCE_CASES) {
  test(`2. Attendance phrasing: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
  });
}

// 3. Student searches (8 cases)
const STUDENT_CASES = [
  ['Tell me about Aarav Sharma', 'student_profile', 'Aarav Sharma'],
  ['What is Kabir Patel attendance?', 'student_attendance', 'Kabir Patel'],
  ['Show marks for Vivaan Mehta', 'student_marks', 'Vivaan Mehta'],
  ['What are the pending fees of Ananya Iyer?', 'student_fees', 'Ananya Iyer'],
  ['Show profile for ADM-2024-0003', 'student_profile', 'Aarav Sharma'],
  ['Check Mathematics marks of ADM-2024-0001', 'student_marks', 'Ananya Iyer'],
  ['Compare Aarav Sharma and Ananya Iyer', 'student_compare', null],
  ['Tell me about Tanya', 'clarification_needed', null],
];

for (const [q, expectedIntent, expectedName] of STUDENT_CASES) {
  test(`3. Student search: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
    if (expectedName) assert.equal(res.entities?.student?.student_name, expectedName);
  });
}

// 4. Faculty searches (8 cases)
const FACULTY_CASES = [
  ['Who is Priya Kapoor?', 'teacher_profile'],
  ['What is the salary of Lucas Bennett?', 'teacher_salary'],
  ['Show attendance of Kavita Rao', 'teacher_attendance'],
  ['Which teacher handles mathematics?', 'teacher_lookup'],
  ['Who is the class teacher of 10th grade?', 'teacher_lookup'],
  ['Show teachers who have taken fewer sessions than allotted.', 'faculty_attendance'],
  ['Show faculty workload and sessions taken', 'faculty_attendance'],
  ['Which teachers deal with Grade 9?', 'teacher_lookup'],
];

for (const [q, expectedIntent] of FACULTY_CASES) {
  test(`4. Faculty search: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
  });
}

// 5. Salary & Fee queries (10 cases)
const FINANCE_CASES = [
  ['Which students have pending fees?', 'student_fees_summary'],
  ['Show fee collection by class', 'student_fees_summary'],
  ['How much fee was collected this month?', 'monthly_fee_collection'],
  ['Compare fee collection with last month', 'monthly_fee_collection'],
  ['Which teachers have pending salaries?', 'faculty_salary'],
  ['What is the highest salary package?', 'faculty_salary'],
  ['What is the lowest salary package?', 'faculty_salary'],
  ['Show overdue student fees', 'student_fees_summary'],
  ['Show scholarship awards', 'scholarship_lookup'],
  ['Show approved scholarships', 'scholarship_lookup'],
];

for (const [q, expectedIntent] of FINANCE_CASES) {
  test(`5. Finance & salary intent: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
  });
}

// 6. Date-based queries (8 cases)
const DATE_CASES = [
  ['How many students absent on 2026-12-25?', '2026-12-25'],
  ['Show students present on December 25, 2026', '2026-12-25'],
  ['Attendance on 25 December 2026', '2026-12-25'],
  ['Who was absent today?', true],
  ['Who did not attend yesterday?', true],
  ['Was everyone present last Friday?', true],
  ['Who was absent on 2026-01-26?', '2026-01-26'],
  ['Check attendance for 2026-09-08', '2026-09-08'],
];

for (const [q, expectedDate] of DATE_CASES) {
  test(`6. Date extraction: "${q}"`, () => {
    const res = detectIntent(q, [], DIR);
    if (expectedDate === true) {
      assert.match(res.entities?.date || '', /^\d{4}-\d{2}-\d{2}$/);
    } else {
      assert.equal(res.entities?.date, expectedDate);
    }
  });
}

// 7. Follow-up questions & context retention (10 cases)
test('7. Context retention: multi-turn ordinal, pronoun, and group isolation', () => {
  const ctx = {
    lastGradeNumber: '10',
    lastSubject: 'Mathematics',
    lastDate: '2026-12-25',
    lastEntity: { type: 'student', record: DIR.students[2] },
  };
  assert.equal(detectIntent('Who is second?', [], DIR, ctx).intent, 'ordinal_rank');
  assert.equal(detectIntent('Who is third in that class?', [], DIR, ctx).entities.rankOffset, 2);
  assert.equal(detectIntent('What about his attendance?', [], DIR, ctx).intent, 'student_attendance');
  assert.equal(detectIntent('What about his marks?', [], DIR, ctx).intent, 'student_marks');
  assert.equal(detectIntent('What about his fees?', [], DIR, ctx).intent, 'student_fees');
  assert.equal(detectIntent('Was everyone present that day?', [], DIR, ctx).entities.date, '2026-12-25');

  updateAgentMemory('u1@edu', 's1', { lastStudentIds: [1, 2, 3] });
  updateAgentMemory('u2@edu', 's1', { lastStudentIds: [50] });
  assert.deepEqual(getAgentMemory('u1@edu', 's1').lastStudentIds, [1, 2, 3]);
  assert.deepEqual(getAgentMemory('u2@edu', 's1').lastStudentIds, [50]);
  clearAgentMemory('u1@edu', 's1');
  assert.deepEqual(getAgentMemory('u1@edu', 's1').lastStudentIds, []);
  assert.deepEqual(getAgentMemory('u2@edu', 's1').lastStudentIds, [50]);
});

// 8. Misspelled questions (10 cases)
const TYPO_CASES = [
  ['studnts with low attendence', 'low_attendance'],
  ['how many studnts abesent today', 'absent_students'],
  ['who faild the last exm', 'exam_failures'],
  ['toper in mathamatics', 'top_students'],
  ['techers with panding salery', 'faculty_salary'],
  ['studnts with overdu fess', 'student_fees_summary'],
  ['libary books overdu', 'library_lookup'],
  ['panding asignments', 'assignment_lookup'],
  ['scholership list', 'scholarship_lookup'],
  ['transprt routes', 'transport_lookup'],
];

for (const [q, expectedIntent] of TYPO_CASES) {
  test(`8. Spelling correction: "${q}"`, () => {
    const norm = normalizeQueryText(q);
    assert.ok(norm.length > 0);
    const res = detectIntent(q, [], DIR);
    assert.equal(res.intent, expectedIntent);
  });
}

// 9. Cross-database SQL generation & merging accuracy (8 cases)
const CROSS_DB_INTENTS = [
  'at_risk_students',
  'low_attendance',
  'absent_students',
  'student_fees_summary',
  'faculty_salary',
  'faculty_attendance',
  'student_profile',
  'student_attendance',
];

for (const intentName of CROSS_DB_INTENTS) {
  test(`9. Cross-DB plan SQL validation: ${intentName}`, () => {
    const mockIntent = {
      intent: intentName,
      normalizedQuestion: intentName,
      entities: {
        student: DIR.students[0],
        teacher: DIR.teachers[0],
        threshold: { op: '<', value: 75 },
        onlyDue: true,
        onlyPending: true,
      },
    };
    const plan = buildPlanFromIntent(mockIntent);
    assert.ok(plan.queries.length >= 2);
    assert.ok(plan.joinKey);
    for (const q of plan.queries) {
      const v = validateSql(q.db, q.sql, { defaultLimit: 1000 });
      assert.equal(v.valid, true, `Invalid SQL for ${intentName} (${q.db}): ${v.error}`);
    }
  });
}

// 10. Complex analytical / verification checks (6 cases)
test('10. Complex analytical verification and deduplication', () => {
  const joined = combineMultiDbResults(
    [
      { db: 'academic', rows: [{ student_id: 3, student_name: 'Aarav', average_marks: 38 }, { student_id: 3, student_name: 'Aarav', extra: 1 }] },
      { db: 'attendance', rows: [{ student_id: 3, attendance_percentage: 55 }] },
      { db: 'finance', rows: [{ student_id: 3, balance_due: 2650 }] },
    ],
    'student_id',
    'inner'
  );
  assert.equal(joined.length, 1);
  assert.equal(joined[0].balance_due, 2650);

  const v1 = verifyAgentResult({ question: 'test', toolExecutions: [{ ok: true }], rows: joined, answer: 'Aarav needs support.', userRole: 'admin' });
  assert.equal(v1.passed, true);

  const masked = applyRoleMasking(joined, 'teacher');
  assert.equal(masked[0].balance_due, '[Restricted]');
  const v2 = verifyAgentResult({ question: 'test', toolExecutions: [{ ok: true }], rows: masked, answer: 'Aarav needs support.', userRole: 'teacher' });
  assert.equal(v2.passed, true);

  assert.equal(checkEnglishOnly('Show top students').allowed, true);
  assert.equal(checkEnglishOnly('తెలుగులో చెప్పండి').allowed, false);
});

// 11. Invalid & ambiguous questions (8 cases)
const INVALID_AMBIGUOUS = [
  ['What was the attendance on February 30, 2026?', (r) => /not a valid calendar date/i.test(r.answer)],
  ['Check attendance for April 31, 2026', (r) => /not a valid calendar date/i.test(r.answer)],
  ['Tell me about Ravi', (r) => r.intent === 'person_not_found'],
  ['Show', (r) => r.intent === 'clarification_needed'],
  ['What about his attendance?', (r) => r.intent === 'clarification_needed'],
  ['Tell me about Tanya', (r) => r.intent === 'clarification_needed'],
  ['Show marks for ADM-9999-0000', (r) => r.intent === 'person_not_found'],
  ['Was everyone present?', (r) => r.intent === 'clarification_needed'],
];

for (const [q, check] of INVALID_AMBIGUOUS) {
  test(`11. Invalid/ambiguous handling: "${q}"`, () => {
    if (/February 30|April 31/i.test(q)) {
      const localRes = answerWithLocalEngine(q);
      assert.ok(check(localRes));
    } else {
      const res = detectIntent(q, [], DIR);
      assert.ok(check(res));
    }
  });
}

// 12. Database connection failure handling (4 cases)
test('12. Database connection failures propagate cleanly without crashing', async () => {
  const failingExecutor = async () => {
    throw new Error('ECONNREFUSED 127.0.0.1:5432');
  };
  await assert.rejects(
    () => executeQueryPlan({ queries: [{ db: 'academic', sql: 'SELECT * FROM students' }] }, failingExecutor),
    /ECONNREFUSED/
  );
  await assert.rejects(
    () => executeQueryPlan({ queries: [{ db: 'finance', sql: 'SELECT * FROM student_fees' }] }, failingExecutor),
    /ECONNREFUSED/
  );
  await assert.rejects(
    () => executeQueryPlan({ queries: [{ db: 'attendance', sql: 'SELECT * FROM student_attendance' }] }, failingExecutor),
    /ECONNREFUSED/
  );
  const v = verifyAgentResult({
    question: 'List students',
    toolExecutions: [{ ok: false, error: 'DB down' }],
    rows: [],
    answer: 'Unable to connect.',
    userRole: 'admin',
  });
  assert.equal(v.passed, false);
});

// 13. AI / Tool error handling & RBAC resilience (4 cases)
test('13. Tool error handling, invalid Zod input, and RBAC denial', async () => {
  const r1 = await executeRegisteredTool('unknown_tool', {}, { userRole: 'admin' });
  assert.equal(r1.ok, false);
  const r2 = await executeRegisteredTool('get_daily_attendance', { date: '2026-99-99' }, { userRole: 'admin' });
  assert.equal(r2.ok, true);
  assert.equal(r2.summary.invalidDate, true);
  const r3 = await executeRegisteredTool('get_monthly_fee_collection', {}, { userRole: 'teacher' });
  assert.equal(r3.permissionDenied, true);
  const r4 = await executeRegisteredTool('draft_fee_reminders', { limit: 100 }, { userRole: 'admin' });
  assert.equal(r4.ok, false);
});

// 14. SQL security restrictions & injection attempts (10 cases)
const INJECTION_CASES = [
  "SELECT * FROM students; DROP TABLE students",
  "DELETE FROM students WHERE student_id = 1",
  "UPDATE student_fees SET paid_amount = 0",
  "INSERT INTO teachers (teacher_name) VALUES ('Evil')",
  "TRUNCATE TABLE marks",
  "ALTER TABLE students ADD COLUMN hacked INT",
  "GRANT ALL ON students TO public",
  "SELECT * FROM students -- bypass",
  "SELECT * FROM student_fees /* comment */",
  "SELECT PG_SLEEP(5) FROM students",
];

for (const sql of INJECTION_CASES) {
  test(`14. SQL injection blocked: "${sql.slice(0, 40)}"`, () => {
    const db = sql.includes('student_fees') ? 'finance' : 'academic';
    assert.equal(validateSql(db, sql).valid, false);
  });
}
