import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { detectIntent } from '../services/intentDetector.js';
import { inferRequiredDomains, validateResultCompleteness } from '../services/agentOrchestrator.js';
import { validateComprehensiveReportData } from '../services/reportValidationService.js';

describe('Phase 4.1 — Deterministic Routing, Completeness & Financial Audit', () => {
  it('1. Scenario A routes to at_risk_students with academic + attendance + finance', () => {
    const q = 'Find students who have attendance below 75%, examination averages below 50%, and outstanding fees. Show the evidence for each condition.';
    const det = detectIntent(q);
    assert.equal(det.intent, 'at_risk_students');
    assert.deepEqual(det.databases.sort(), ['academic', 'attendance', 'finance']);

    const reqDomains = inferRequiredDomains(q);
    assert.deepEqual(reqDomains.sort(), ['academic', 'attendance', 'finance']);
  });

  it('2. Scenario A missing finance tool is flagged as partial instead of silent success', () => {
    const q = 'Find students who have attendance below 75%, examination averages below 50%, and outstanding fees.';
    const requiredDomains = inferRequiredDomains(q);
    const res = validateResultCompleteness({
      requiredDomains,
      toolRes: { ok: true, databasesUsed: ['academic', 'attendance'], rows: [{ student_id: 1 }] },
      rows: [{ student_id: 1 }],
    });
    assert.equal(res.completenessStatus, 'partial');
    assert.deepEqual(res.missingDomains, ['finance']);
  });

  it('3. Scenario C requires both academic and attendance domains', () => {
    const q = 'Identify students whose attendance deteriorated between November and December and determine whether their examination performance also declined.';
    const reqDomains = inferRequiredDomains(q);
    assert.deepEqual(reqDomains.sort(), ['academic', 'attendance']);

    const partial = validateResultCompleteness({
      requiredDomains: reqDomains,
      toolRes: { ok: true, databasesUsed: ['attendance'], rows: [{ month: '2026-12' }] },
      rows: [{ month: '2026-12' }],
    });
    assert.equal(partial.completenessStatus, 'partial');
    assert.deepEqual(partial.missingDomains, ['academic']);
  });

  it('4. Distinguishes complete, partial, failed, and no_matching_records statuses', () => {
    const req = ['academic', 'attendance'];
    assert.equal(
      validateResultCompleteness({ requiredDomains: req, toolRes: { ok: true, databasesUsed: ['academic', 'attendance'] }, rows: [{ id: 1 }] }).completenessStatus,
      'complete'
    );
    assert.equal(
      validateResultCompleteness({ requiredDomains: req, toolRes: { ok: true, databasesUsed: ['academic', 'attendance'] }, rows: [] }).completenessStatus,
      'no_matching_records'
    );
    assert.equal(
      validateResultCompleteness({ requiredDomains: req, toolRes: { ok: false, error: 'DB error' }, rows: [] }).completenessStatus,
      'failed'
    );
  });

  it('5. Financial reconciliation catches Pending with partial payment and balance drift', () => {
    const v = validateComprehensiveReportData({
      attendance: { totalRecords: 10, presentCount: 10, absentCount: 0, lateCount: 0, excusedCount: 0, otherCount: 0, overallAttendancePct: 100 },
      finance: {
        totalBilled: 1000,
        totalPaid: 600,
        totalOutstanding: 400,
        transactionTotal: 550,
        statusBreakdown: [{ payment_status: 'Pending', record_count: 1, balance_due: 400 }],
        misclassifiedPending: [{ fee_id: 31, paid_amount: 600, total_fee: 1000, payment_status: 'Pending' }],
      },
      academic: { excludedInvalidMarksCount: 0, exams: [] },
      faculty: { uniqueFacultyCount: 0, members: [], orphanAssignmentsCount: 0 },
    });
    assert.equal(v.passed, false);
    assert.ok(v.failures.some((f) => /Payment transactions vs student_fees/i.test(f.failedValidation)));
    assert.ok(v.failures.some((f) => /31/.test(f.discrepancy)));
  });
});
