import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSql } from '../services/sqlValidator.js';
import { getCachedQueryResult, setCachedQueryResult, getObservabilityMetrics, recordQueryTrace } from '../services/queryCache.js';
import { answerWithLocalEngine } from '../services/localChatEngine.js';
import { checkEnglishOnly, applyRoleMasking } from '../services/securityGuard.js';

test('AST validator allows semicolons inside string literals', () => {
  const res = validateSql('academic', "SELECT student_name FROM students WHERE parent_name <> 'A;B'");
  assert.equal(res.valid, true);
});

test('AST validator supports WITH CTEs and rejects unknown tables', () => {
  const ok = validateSql('academic', 'WITH top_s AS (SELECT student_id FROM students) SELECT * FROM top_s');
  assert.equal(ok.valid, true);

  const bad = validateSql('academic', 'SELECT * FROM secret_table');
  assert.equal(bad.valid, false);
});

test('English-only guard blocks non-English scripts and language requests', () => {
  assert.equal(checkEnglishOnly('Show top 10 students').allowed, true);
  assert.equal(checkEnglishOnly('తెలుగులో చెప్పండి').allowed, false);
  assert.equal(checkEnglishOnly('विद्यार्थियों की उपस्थिति दिखाओ').allowed, false);
  assert.equal(checkEnglishOnly('tell me attendance in telugu').allowed, false);
});

test('RBAC sensitive-data masking restricts financial/DOB fields for teachers and marks for accountants', () => {
  const sample = [{ student_name: 'Ananya Iyer', marks_obtained: 92, balance_due: 500, contact_number: '555-1001', date_of_birth: '2012-03-14' }];

  const forTeacher = applyRoleMasking(sample, 'teacher');
  assert.equal(forTeacher[0].marks_obtained, 92);
  assert.equal(forTeacher[0].balance_due, '[Restricted]');
  assert.equal(forTeacher[0].contact_number, '[Restricted]');

  const forAccountant = applyRoleMasking(sample, 'accountant');
  assert.equal(forAccountant[0].balance_due, 500);
  assert.equal(forAccountant[0].marks_obtained, '[Restricted]');

  const forAdmin = applyRoleMasking(sample, 'admin');
  assert.equal(forAdmin[0].balance_due, 500);
  assert.equal(forAdmin[0].marks_obtained, 92);
});

test('queryCache stores, retrieves, and tracks observability metrics', () => {
  setCachedQueryResult('total students', { rowCount: 1, answer: '520' }, 5000);
  const hit = getCachedQueryResult('TOTAL STUDENTS');
  assert.equal(hit.answer, '520');
  recordQueryTrace({ question: 'total students', mode: 'gemini', durationMs: 12, rowCount: 1 });
  const metrics = getObservabilityMetrics();
  assert.ok(metrics.hits >= 1);
  assert.ok(metrics.totalQueries >= 1);
});

test('evaluation: invalid calendar date returns clarification', () => {
  const res = answerWithLocalEngine('What was the attendance on February 30, 2026?');
  assert.equal(res.rowCount, 0);
  assert.match(res.answer, /not a valid calendar date/i);
});

test('evaluation: follow-up "everyone present that day" resolves date from history', () => {
  const res = answerWithLocalEngine('So everyone is present that day?', [
    { role: 'user', content: 'attendance on 2026-08-04' },
  ]);
  assert.match(res.answer, /2026-08-04/);
});
