import test from 'node:test';
import assert from 'node:assert/strict';
import { rankStudentsWithTies, computeExamImprovement } from '../services/studentIntelligenceService.js';
import { calculateAttendancePercentage, computeConsecutiveAbsences } from '../services/attendanceIntelligenceService.js';
import { calculateFeeBalance, canAccessFinance } from '../services/financeIntelligenceService.js';
import { getConversationContext, updateConversationContext, clearConversationContext } from '../services/contextManager.js';
import { validateSql } from '../services/sqlValidator.js';

test('rankStudentsWithTies applies competition ranking (1,1,3) and excludes missing scores', () => {
  const ranked = rankStudentsWithTies([
    { student_id: 1, student_name: 'A', average_marks: 90 },
    { student_id: 2, student_name: 'B', average_marks: 95 },
    { student_id: 3, student_name: 'C', average_marks: 95 },
    { student_id: 4, student_name: 'D', average_marks: null },
    { student_id: 5, student_name: 'E', average_marks: undefined },
    { student_id: 6, student_name: 'F', average_marks: NaN },
  ]);

  assert.equal(ranked.length, 3);
  assert.deepEqual(
    ranked.map((r) => ({ id: r.student_id, rank: r.rank })),
    [
      { id: 2, rank: 1 },
      { id: 3, rank: 1 },
      { id: 1, rank: 3 },
    ]
  );
});

test('computeExamImprovement calculates exact deltas and ignores students missing either exam', () => {
  const prev = [
    { student_id: 1, student_name: 'A', class_name: 'Grade 10', avg_marks: 60 },
    { student_id: 2, student_name: 'B', class_name: 'Grade 10', avg_marks: 80 },
    { student_id: 3, student_name: 'C', class_name: 'Grade 10', avg_marks: 50 },
  ];
  const latest = [
    { student_id: 1, student_name: 'A', class_name: 'Grade 10', avg_marks: 78.5 },
    { student_id: 2, student_name: 'B', class_name: 'Grade 10', avg_marks: 74 },
    { student_id: 4, student_name: 'D', class_name: 'Grade 10', avg_marks: 90 },
  ];
  const out = computeExamImprovement(prev, latest);
  assert.equal(out.length, 2);
  assert.equal(out[0].student_id, 1);
  assert.equal(out[0].improvement_delta, 18.5);
  assert.equal(out[1].student_id, 2);
  assert.equal(out[1].improvement_delta, -6);
});

test('attendance helpers avoid division by zero and compute consecutive absences accurately', () => {
  assert.equal(calculateAttendancePercentage(0, 0), null);
  assert.equal(calculateAttendancePercentage(3, 4), 75);

  const streaks = computeConsecutiveAbsences([
    { student_id: 10, attendance_date: '2026-12-01', status: 'Absent' },
    { student_id: 10, attendance_date: '2026-12-02', status: 'Absent' },
    { student_id: 10, attendance_date: '2026-12-03', status: 'Absent' },
    { student_id: 10, attendance_date: '2026-12-04', status: 'Present' },
    { student_id: 10, attendance_date: '2026-12-05', status: 'Absent' },
    { student_id: 11, attendance_date: '2026-12-01', status: 'Absent' },
    { student_id: 11, attendance_date: '2026-12-02', status: 'Present' },
  ], 2);

  assert.equal(streaks.length, 1);
  assert.equal(streaks[0].student_id, 10);
  assert.equal(streaks[0].max_consecutive_absences, 3);
  assert.equal(streaks[0].last_absent_date, '2026-12-03');
});

test('finance helpers enforce RBAC and compute fee balance safely', () => {
  assert.equal(canAccessFinance('admin'), true);
  assert.equal(canAccessFinance('accountant'), true);
  assert.equal(canAccessFinance('teacher'), false);
  assert.equal(canAccessFinance('student'), false);

  assert.equal(calculateFeeBalance(5000, 3200, 300), 1500);
  assert.equal(calculateFeeBalance(1000, 1200, 0), 0);
});

test('contextManager isolates context strictly by user email and sessionId', () => {
  updateConversationContext('admin@edumind.edu', 's1', { lastGradeNumber: '10', lastEntity: { type: 'student', record: { student_id: 1, student_name: 'A' } } });
  updateConversationContext('teacher@edumind.edu', 's1', { lastGradeNumber: '9' });
  updateConversationContext('admin@edumind.edu', 's2', { lastGradeNumber: '12' });

  assert.equal(getConversationContext('admin@edumind.edu', 's1').lastGradeNumber, '10');
  assert.equal(getConversationContext('teacher@edumind.edu', 's1').lastGradeNumber, '9');
  assert.equal(getConversationContext('teacher@edumind.edu', 's1').lastEntity, undefined);
  assert.equal(getConversationContext('admin@edumind.edu', 's2').lastGradeNumber, '12');

  clearConversationContext('admin@edumind.edu', 's1');
  assert.equal(getConversationContext('admin@edumind.edu', 's1'), null);
  assert.equal(getConversationContext('admin@edumind.edu', 's2').lastGradeNumber, '12');
});

test('validateSql blocks additional injection, privilege, and DoS keywords', () => {
  for (const sql of [
    'TRUNCATE TABLE students',
    'ALTER TABLE students ADD COLUMN x INT',
    'CREATE TABLE evil (id INT)',
    'GRANT ALL ON students TO public',
    'REVOKE SELECT ON students FROM academic_user',
    'SELECT PG_SLEEP(10) FROM students',
    'SELECT SLEEP(10) FROM student_fees',
    'SELECT * FROM students # comment',
  ]) {
    const db = sql.includes('student_fees') ? 'finance' : 'academic';
    assert.equal(validateSql(db, sql).valid, false, `Expected rejection for: ${sql}`);
  }
});
