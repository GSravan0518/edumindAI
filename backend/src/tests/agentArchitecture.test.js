import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_MAP, listToolsForRole, getGeminiFunctionDeclarations, executeRegisteredTool } from '../services/agentToolRegistry.js';
import { verifyAgentResult } from '../services/agentVerifier.js';
import { getAgentMemory, updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';

test('agentToolRegistry exposes typed tools plus guarded read-only analytics tool (zero mutating tools)', () => {
  const decls = getGeminiFunctionDeclarations('admin');
  const names = decls.map((d) => d.name);

  assert.ok(names.length >= 20);
  assert.equal(names.includes('execute_sql'), false);
  assert.equal(names.includes('run_guarded_analytics_query'), true);

  for (const tool of TOOL_MAP.values()) {
    assert.ok(tool.name && tool.group && tool.description && tool.outputSchema);
    assert.ok(Array.isArray(tool.requiredRoles) && tool.requiredRoles.length > 0);
    assert.equal(tool.mutatesDatabase, false, `Tool ${tool.name} must not mutate DB directly`);
  }
});

test('run_guarded_analytics_query enforces RBAC and AST read-only validation', async () => {
  const finDenied = await executeRegisteredTool(
    'run_guarded_analytics_query',
    { db: 'finance', purpose: 'Check fees', sql: 'SELECT * FROM student_fees' },
    { userRole: 'teacher' }
  );
  assert.equal(finDenied.ok, false);
  assert.equal(finDenied.permissionDenied, true);

  for (const unsafeSql of [
    'DROP TABLE students',
    'DELETE FROM students WHERE student_id = 1',
    'SELECT * FROM students; DROP TABLE students',
    'SELECT PG_SLEEP(10) FROM students',
    'SELECT * FROM secret_unknown_table',
  ]) {
    const res = await executeRegisteredTool(
      'run_guarded_analytics_query',
      { db: 'academic', purpose: 'Test unsafe', sql: unsafeSql },
      { userRole: 'admin' }
    );
    assert.equal(res.ok, false, `Expected rejection for: ${unsafeSql}`);
    assert.match(res.error, /validation rejected/i);
  }
});

test('listToolsForRole restricts finance tools from teachers and attendance alert drafts from accountants', () => {
  const teacherTools = listToolsForRole('teacher').map((t) => t.name);
  assert.equal(teacherTools.includes('get_student_fee_summary'), false);
  assert.equal(teacherTools.includes('get_monthly_fee_collection'), false);
  assert.equal(teacherTools.includes('get_faculty_salary_status'), false);
  assert.equal(teacherTools.includes('draft_fee_reminders'), false);
  assert.equal(teacherTools.includes('draft_attendance_alerts'), true);

  const acctTools = listToolsForRole('accountant').map((t) => t.name);
  assert.equal(acctTools.includes('draft_fee_reminders'), true);
  assert.equal(acctTools.includes('draft_attendance_alerts'), false);
});

test('executeRegisteredTool enforces RBAC and Zod input validation before execution', async () => {
  const denied = await executeRegisteredTool('get_monthly_fee_collection', {}, { userRole: 'teacher' });
  assert.equal(denied.ok, false);
  assert.equal(denied.permissionDenied, true);

  const badDate = await executeRegisteredTool('get_daily_attendance', { date: 'not-a-date' }, { userRole: 'admin' });
  assert.equal(badDate.ok, false);
  assert.match(badDate.error, /Invalid input/i);

  const badThresh = await executeRegisteredTool('get_low_attendance_students', { threshold: 250 }, { userRole: 'admin' });
  assert.equal(badThresh.ok, false);
  assert.match(badThresh.error, /Invalid input/i);

  const unknown = await executeRegisteredTool('drop_all_tables', {}, { userRole: 'admin' });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /Unknown tool/i);
});

test('verifyAgentResult removes duplicates, flags anomalies, and enforces role leakage checks', () => {
  const res = verifyAgentResult({
    question: 'Show students below 75%',
    toolExecutions: [{ ok: true, tool: 'get_low_attendance_students' }],
    rows: [
      { student_id: 1, student_name: 'A', attendance_percentage: 60 },
      { student_id: 1, student_name: 'A', attendance_percentage: 60 },
      { student_id: 2, student_name: 'B', attendance_percentage: 70 },
    ],
    answer: 'Two students are below 75%.',
    userRole: 'admin',
  });
  assert.equal(res.passed, true);
  assert.equal(res.duplicatesRemoved, 1);
  assert.equal(res.cleanedRows.length, 2);

  const leaked = verifyAgentResult({
    question: 'Fees',
    toolExecutions: [{ ok: true }],
    rows: [{ student_id: 1, balance_due: 1500 }],
    answer: 'Balance is 1500',
    userRole: 'teacher',
  });
  assert.equal(leaked.passed, false);
  assert.equal(leaked.checks.find((c) => c.name === 'Permissions respected').passed, false);

  const badPct = verifyAgentResult({
    question: 'Attendance',
    toolExecutions: [{ ok: true }],
    rows: [{ student_id: 1, attendance_percentage: 145 }],
    answer: '145%',
    userRole: 'admin',
  });
  assert.equal(badPct.passed, false);
  assert.equal(badPct.checks.find((c) => c.name === 'Calculations verified').passed, false);
});

test('agentMemory isolates multi-turn state strictly across users and sessions', () => {
  updateAgentMemory('admin@edumind.edu', 'ag-1', { lastGradeNumber: '10', lastDomain: 'attendance', lastDirection: 'asc', lastGroupBy: 'day', lastStudentIds: [5, 50, 62] });
  updateAgentMemory('teacher@edumind.edu', 'ag-1', { lastGradeNumber: '8', lastDomain: 'academic' });

  const adminMem = getAgentMemory('admin@edumind.edu', 'ag-1');
  const teacherMem = getAgentMemory('teacher@edumind.edu', 'ag-1');
  assert.equal(adminMem.lastGradeNumber, '10');
  assert.equal(adminMem.lastGroupBy, 'day');
  assert.deepEqual(adminMem.lastStudentIds, [5, 50, 62]);
  assert.equal(teacherMem.lastGradeNumber, '8');
  assert.equal(teacherMem.lastGroupBy, null);
  assert.deepEqual(teacherMem.lastStudentIds, []);

  clearAgentMemory('admin@edumind.edu', 'ag-1');
  assert.equal(getAgentMemory('admin@edumind.edu', 'ag-1').lastGradeNumber, null);
  assert.equal(getAgentMemory('teacher@edumind.edu', 'ag-1').lastGradeNumber, '8');
});

test('get_group_student_metrics enforces RBAC on fees for teachers', async () => {
  const denied = await executeRegisteredTool(
    'get_group_student_metrics',
    { student_ids: [1, 2, 3], metric: 'fees' },
    { userRole: 'teacher' }
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.permissionDenied, true);
});
