import test from 'node:test';
import assert from 'node:assert/strict';
import { executeQueryPlan, combineMultiDbResults } from '../services/queryOrchestrator.js';

/**
 * Phase 4: Isolated Database Integrity Verification Tests.
 * Uses strictly isolated mock/in-memory datasets (NEVER writes to production DBs)
 * to verify all positive and negative integrity rules.
 */

function checkStudentIntegrity(students, classes, sections) {
  const classIds = new Set(classes.map((c) => c.class_id));
  const sectionMap = new Map(sections.map((s) => [s.section_id, s]));
  const seenAdm = new Set();
  const issues = [];

  for (const st of students) {
    if (!st.admission_number) issues.push(`Missing admission_number for student ${st.student_id}`);
    else if (seenAdm.has(st.admission_number)) issues.push(`Duplicate admission_number: ${st.admission_number}`);
    seenAdm.add(st.admission_number);

    if (!classIds.has(st.class_id)) issues.push(`Invalid class_id ${st.class_id} for student ${st.student_id}`);
    const sec = sectionMap.get(st.section_id);
    if (!sec) issues.push(`Invalid section_id ${st.section_id} for student ${st.student_id}`);
    else if (sec.class_id !== st.class_id) issues.push(`Section/class mismatch for student ${st.student_id}`);
  }
  return issues;
}

function checkFacultyAssignments(teachers, subjects, classes, assignments) {
  const tIds = new Set(teachers.map((t) => t.teacher_id));
  const sIds = new Set(subjects.map((s) => s.subject_id));
  const cIds = new Set(classes.map((c) => c.class_id));
  const issues = [];
  for (const a of assignments) {
    if (!tIds.has(a.teacher_id)) issues.push(`Orphan teacher_id ${a.teacher_id}`);
    if (!sIds.has(a.subject_id)) issues.push(`Orphan subject_id ${a.subject_id}`);
    if (!cIds.has(a.class_id)) issues.push(`Orphan class_id ${a.class_id}`);
  }
  return issues;
}

function checkAttendanceUniqueness(records) {
  const seen = new Set();
  const dups = [];
  for (const r of records) {
    const key = `${r.session_id}:${r.student_id}`;
    if (seen.has(key)) dups.push(key);
    seen.add(key);
  }
  return dups;
}

function checkMarksValidity(marks) {
  return marks.filter((m) => m.marks_obtained < 0 || m.maximum_marks <= 0 || m.marks_obtained > m.maximum_marks);
}

function checkFeeReconciliation(fees, payments) {
  const paySums = new Map();
  for (const p of payments) {
    paySums.set(p.fee_id, (paySums.get(p.fee_id) || 0) + Number(p.amount_paid));
  }
  const issues = [];
  for (const f of fees) {
    const actualPaid = paySums.get(f.fee_id) || 0;
    if (Math.abs(Number(f.paid_amount) - actualPaid) > 0.01) {
      issues.push({ fee_id: f.fee_id, issue: 'paid_amount_mismatch_payments' });
    }
    if (f.payment_status === 'Pending' && Number(f.paid_amount) > 0) {
      issues.push({ fee_id: f.fee_id, issue: 'pending_with_partial_payment' });
    }
    if (f.payment_status === 'Paid' && Math.abs(Number(f.total_fee) - Number(f.paid_amount)) > 0.01) {
      issues.push({ fee_id: f.fee_id, issue: 'paid_with_remaining_balance' });
    }
  }
  return issues;
}

test('Phase 4: Student uniqueness, FK, and section-class consistency (positive & negative)', () => {
  const classes = [{ class_id: 1 }, { class_id: 2 }];
  const sections = [{ section_id: 10, class_id: 1 }, { section_id: 20, class_id: 2 }];

  assert.deepEqual(
    checkStudentIntegrity(
      [{ student_id: 1, admission_number: 'ADM-001', class_id: 1, section_id: 10 }],
      classes,
      sections
    ),
    []
  );

  const bad = checkStudentIntegrity(
    [
      { student_id: 1, admission_number: 'ADM-001', class_id: 1, section_id: 20 }, // class/section mismatch
      { student_id: 2, admission_number: 'ADM-001', class_id: 99, section_id: 10 }, // dup adm + bad class
    ],
    classes,
    sections
  );
  assert.equal(bad.length, 4);
});

test('Phase 4: Faculty assignment FK integrity (positive & negative)', () => {
  const ok = checkFacultyAssignments([{ teacher_id: 1 }], [{ subject_id: 1 }], [{ class_id: 1 }], [{ teacher_id: 1, subject_id: 1, class_id: 1 }]);
  assert.deepEqual(ok, []);

  const bad = checkFacultyAssignments([{ teacher_id: 1 }], [{ subject_id: 1 }], [{ class_id: 1 }], [{ teacher_id: 99, subject_id: 2, class_id: 3 }]);
  assert.equal(bad.length, 3);
});

test('Phase 4: Attendance uniqueness detects duplicate session-student rows', () => {
  assert.deepEqual(checkAttendanceUniqueness([{ session_id: 1, student_id: 1 }, { session_id: 1, student_id: 2 }]), []);
  assert.deepEqual(checkAttendanceUniqueness([{ session_id: 1, student_id: 1 }, { session_id: 1, student_id: 1 }]), ['1:1']);
});

test('Phase 4: Examination marks bounds check rejects negative and overflow marks', () => {
  assert.equal(checkMarksValidity([{ marks_obtained: 85, maximum_marks: 100 }]).length, 0);
  assert.equal(checkMarksValidity([{ marks_obtained: -5, maximum_marks: 100 }, { marks_obtained: 105, maximum_marks: 100 }]).length, 2);
});

test('Phase 4: Payment-to-fee reconciliation catches status mismatches and payment sum drift', () => {
  assert.deepEqual(
    checkFeeReconciliation(
      [{ fee_id: 1, total_fee: 4000, paid_amount: 600, payment_status: 'Partial' }],
      [{ fee_id: 1, amount_paid: 600 }]
    ),
    []
  );

  const issues = checkFeeReconciliation(
    [
      { fee_id: 31, total_fee: 3600, paid_amount: 600, payment_status: 'Pending' },
      { fee_id: 32, total_fee: 3600, paid_amount: 1000, payment_status: 'Paid' },
    ],
    [{ fee_id: 31, amount_paid: 600 }, { fee_id: 32, amount_paid: 500 }]
  );
  assert.equal(issues.length, 3);
});

test('Phase 4: Cross-database join & DB failure handling stay safe in isolation', async () => {
  const joined = combineMultiDbResults(
    [
      { db: 'academic', rows: [{ student_id: 16, student_name: 'Student 16' }] },
      { db: 'finance', rows: [{ student_id: 16, balance_due: 3000 }] },
    ],
    'student_id',
    'inner'
  );
  assert.equal(joined.length, 1);
  assert.equal(joined[0].balance_due, 3000);

  await assert.rejects(
    () => executeQueryPlan({ queries: [{ db: 'finance', sql: 'SELECT * FROM student_fees' }] }, async () => { throw new Error('Connection refused'); }),
    /Connection refused/
  );
});
