import test from 'node:test';
import assert from 'node:assert/strict';
import { combineMultiDbResults, executeQueryPlan } from '../services/queryOrchestrator.js';

test('combineMultiDbResults performs inner join across 3 databases on student_id', () => {
  const resultSets = [
    {
      db: 'academic',
      rows: [
        { student_id: 3, student_name: 'Aarav Sharma', marks_obtained: 32 },
        { student_id: 7, student_name: 'Rohan Verma', marks_obtained: 28 },
        { student_id: 1, student_name: 'Ananya Iyer', marks_obtained: 92 },
      ],
    },
    {
      db: 'finance',
      rows: [
        { student_id: 3, payment_status: 'Overdue', balance_due: 1600 },
        { student_id: 7, payment_status: 'Pending', balance_due: 2800 },
      ],
    },
    {
      db: 'attendance',
      rows: [
        { student_id: 3, attendance_percentage: 50 },
        { student_id: 7, attendance_percentage: 40 },
        { student_id: 14, attendance_percentage: 70 },
      ],
    },
  ];

  const combined = combineMultiDbResults(resultSets, 'student_id', 'inner');
  assert.equal(combined.length, 2);
  assert.deepEqual(
    combined.map((r) => r.student_name),
    ['Aarav Sharma', 'Rohan Verma']
  );
  assert.equal(combined[0].balance_due, 1600);
  assert.equal(combined[0].attendance_percentage, 50);
});

test('executeQueryPlan validates SQL and executes across mock DBs', async () => {
  const mockExecutor = async (dbKey) => {
    if (dbKey === 'academic') return [{ student_id: 12, student_name: 'Kabir Patel', marks_obtained: 35 }];
    if (dbKey === 'finance') return [{ student_id: 12, payment_status: 'Pending', balance_due: 2700 }];
    if (dbKey === 'attendance') return [{ student_id: 12, attendance_percentage: 60 }];
    return [];
  };

  const plan = {
    joinKey: 'student_id',
    joinType: 'inner',
    queries: [
      { db: 'academic', purpose: 'Low math marks', sql: 'SELECT student_id, student_name, marks_obtained FROM marks' },
      { db: 'finance', purpose: 'Pending fees', sql: 'SELECT student_id, payment_status FROM student_fees' },
      { db: 'attendance', purpose: 'Low attendance', sql: 'SELECT student_id FROM student_attendance' },
    ],
  };

  const { queryLogs, combinedRows } = await executeQueryPlan(plan, mockExecutor);
  assert.equal(queryLogs.length, 3);
  assert.equal(combinedRows.length, 1);
  assert.equal(combinedRows[0].student_name, 'Kabir Patel');
});

test('executeQueryPlan rejects unsafe SQL before calling executor', async () => {
  let called = false;
  const mockExecutor = async () => {
    called = true;
    return [];
  };

  await assert.rejects(
    () =>
      executeQueryPlan(
        {
          queries: [{ db: 'academic', sql: 'DROP TABLE students' }],
        },
        mockExecutor
      ),
    /SQL validation failed/
  );
  assert.equal(called, false);
});

test('combineMultiDbResults deduplicates duplicate joinKey rows in primary result set', () => {
  const resultSets = [
    {
      db: 'academic',
      rows: [
        { student_id: 5, student_name: 'Maya Lin', marks_obtained: 80 },
        { student_id: 5, student_name: 'Maya Lin', subject_extra: 'Physics' },
      ],
    },
    {
      db: 'attendance',
      rows: [{ student_id: 5, attendance_percentage: 95 }],
    },
  ];
  const combined = combineMultiDbResults(resultSets, 'student_id', 'inner');
  assert.equal(combined.length, 1);
  assert.equal(combined[0].student_name, 'Maya Lin');
  assert.equal(combined[0].subject_extra, 'Physics');
  assert.equal(combined[0].attendance_percentage, 95);
});
