import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { detectIntent, extractAllMonthFilters } from '../services/intentDetector.js';
import { getAgentMemory, updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';
import { executeRegisteredTool, TOOL_MAP } from '../services/agentToolRegistry.js';
import {
  withBoundedGeminiRetry,
  isGeminiInCooldown,
  resetGeminiCooldownForTest,
} from '../services/geminiProvider.js';
import { validateComprehensiveReportData } from '../services/reportValidationService.js';
import { verifyAgentResult } from '../services/agentVerifier.js';
import { executeQueryPlan } from '../services/queryOrchestrator.js';

describe('Phase 3 — Advanced Contextual Reasoning, Multi-DB & Fallback', () => {
  it('1. NLU parses last month, December absenteeism, two-month comparisons, and most missed days', () => {
    const lastMo = detectIntent('How many students were absent last month?');
    assert.equal(lastMo.intent, 'absent_students');
    assert.match(lastMo.entities.month, /^202\d-\d{2}$/);

    const dec = detectIntent('What was the total absence count in December 2026?');
    assert.equal(dec.intent, 'absent_students');
    assert.equal(dec.entities.month, '2026-12');

    const twoMo = extractAllMonthFilters('Were absences higher in December than November?');
    assert.equal(twoMo.length, 2);
    assert.match(twoMo[0], /-12$/);
    assert.match(twoMo[1], /-11$/);

    const mostMissed = detectIntent('Which students missed the most school days?');
    assert.equal(mostMissed.intent, 'attendance_summary');
    assert.equal(mostMissed.entities.groupBy, 'student');
    assert.equal(mostMissed.entities.direction, 'desc');
    assert.equal(mostMissed.entities.sortBy, 'absent_count');
  });

  it('2. Context tracks previousDate, lastWorseDate, and lastComparedDates cleanly', () => {
    const email = 'p3-ctx@edumind.edu';
    const sid = 'p3-sess';
    clearAgentMemory(email, sid);
    updateAgentMemory(email, sid, { lastDomain: 'attendance', lastDate: '2026-12-25' });
    updateAgentMemory(email, sid, { lastDate: '2026-12-24' });
    updateAgentMemory(email, sid, { lastWorseDate: '2026-12-25', lastComparedDates: ['2026-12-25', '2026-12-24'] });

    const mem = getAgentMemory(email, sid);
    assert.equal(mem.previousDate, '2026-12-25');
    assert.equal(mem.lastDate, '2026-12-24');
    assert.equal(mem.lastWorseDate, '2026-12-25');
    assert.deepEqual(mem.lastComparedDates, ['2026-12-25', '2026-12-24']);
  });

  it('3. Tool schemas support section-wise ranking, month comparison, and pending fees + attendance', async () => {
    assert.equal(TOOL_MAP.get('compare_attendance_months').inputSchema.safeParse({ month_a: '2026-11', month_b: '2026-12' }).success, true);
    assert.equal(TOOL_MAP.get('get_student_fee_summary').inputSchema.safeParse({ mode: 'pending_with_attendance' }).success, true);

    const teacherDenied = await executeRegisteredTool(
      'get_student_fee_summary',
      { mode: 'pending_with_attendance' },
      { userRole: 'teacher', userEmail: 't@edumind.edu' }
    );
    assert.equal(teacherDenied.ok, false);
    assert.equal(teacherDenied.permissionDenied, true);
  });

  it('4. Gemini rate-limit (429) triggers cooldown without retry storm; 503 retries once', async () => {
    resetGeminiCooldownForTest();
    let calls429 = 0;
    await assert.rejects(
      () =>
        withBoundedGeminiRetry(async () => {
          calls429 += 1;
          throw new Error('429 RESOURCE_EXHAUSTED');
        }),
      /rate limit/i
    );
    assert.equal(calls429, 1);
    assert.equal(isGeminiInCooldown(), true);

    // Subsequent call during cooldown skips upstream immediately
    let calledDuringCooldown = 0;
    await assert.rejects(
      () =>
        withBoundedGeminiRetry(async () => {
          calledDuringCooldown += 1;
          return 'ok';
        }),
      /cooldown/i
    );
    assert.equal(calledDuringCooldown, 0);

    resetGeminiCooldownForTest();
    let calls503 = 0;
    const ok503 = await withBoundedGeminiRetry(
      async () => {
        calls503 += 1;
        if (calls503 === 1) throw new Error('503 UNAVAILABLE');
        return 'recovered';
      },
      { maxRetries: 1, baseDelayMs: 5 }
    );
    assert.equal(ok503, 'recovered');
    assert.equal(calls503, 2);
  });

  it('5. Deterministic validation catches duplicate rows, empty results, and partial DB failures', async () => {
    const dupCheck = verifyAgentResult({
      question: 'Show absent students',
      toolExecutions: [{ ok: true }],
      rows: [
        { student_id: 1, student_name: 'Aarav' },
        { student_id: 1, student_name: 'Aarav' },
      ],
      answer: '1 student',
      userRole: 'admin',
    });
    assert.equal(dupCheck.cleanedRows.length, 1);

    const emptyRes = await executeQueryPlan(
      { joinKey: null, queries: [{ db: 'academic', sql: 'SELECT student_id FROM students' }] },
      async () => []
    );
    assert.deepEqual(emptyRes.combinedRows, []);

    await assert.rejects(
      () =>
        executeQueryPlan(
          {
            joinKey: 'student_id',
            queries: [
              { db: 'academic', sql: 'SELECT student_id FROM students' },
              { db: 'finance', sql: 'SELECT student_id FROM student_fees' },
            ],
          },
          async (db) => {
            if (db === 'finance') throw new Error('MySQL unavailable');
            return [{ student_id: 1 }];
          }
        ),
      /MySQL unavailable/
    );

    const invalidFin = validateComprehensiveReportData({
      attendance: { totalRecords: 10, presentCount: 10, absentCount: 0, lateCount: 0, excusedCount: 0, otherCount: 0, overallAttendancePct: 100 },
      finance: { totalBilled: 500, totalPaid: 100, totalOutstanding: 100, transactionTotal: 100, statusBreakdown: [], misclassifiedPending: [] },
      academic: { excludedInvalidMarksCount: 0, exams: [] },
      faculty: { uniqueFacultyCount: 0, members: [], orphanAssignmentsCount: 0 },
    });
    assert.equal(invalidFin.passed, false);
  });
});
