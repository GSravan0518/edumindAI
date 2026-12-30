import test from 'node:test';
import assert from 'node:assert/strict';
import { academicPool, attendancePool, financePool, isDemoMode } from '../config/databases.js';
import { runLangGraphAgent } from '../services/langgraphOrchestrator.js';
import { executeRegisteredTool } from '../services/agentToolRegistry.js';

const skipLiveDb = isDemoMode('academic') || isDemoMode('attendance') || isDemoMode('finance');

test('Phase E & F — LangGraph Orchestration & Academic-Year Tools', { skip: skipLiveDb }, async (t) => {
  await t.test('1. LangGraph routes out-of-domain query to domain-gate without DB execution', async () => {
    const res = await runLangGraphAgent({
      question: 'Who won the FIFA World Cup in 2022?',
      history: [],
      userEmail: 'phase-ef@edumind.edu',
      userRole: 'admin',
      sessionId: 'ef-ood-1',
      hasDbKeyword: false,
    });
    assert.equal(res.mode, 'out-of-domain');
    assert.equal(res.databaseExecuted, false);
    assert.deepEqual(res.graphTrace, [
      'retrieve_context',
      'identify_intent',
      'validate_domain_and_permissions',
    ]);
  });

  await t.test('2. LangGraph routes school query through academic-year + execution + verification nodes', async () => {
    const res = await runLangGraphAgent({
      question: 'How many students are currently enrolled in 2026-2027?',
      history: [],
      userEmail: 'phase-ef@edumind.edu',
      userRole: 'admin',
      sessionId: 'ef-school-1',
      hasDbKeyword: true,
    });
    assert.equal(res.academicYear, '2026-2027');
    assert.ok(res.graphTrace.includes('determine_academic_year'));
    assert.ok(res.graphTrace.includes('execute_agent_workflow'));
    assert.ok(res.graphTrace.includes('verify_final_answer'));
    assert.match(res.answer, /520/);
  });

  await t.test('3. get_school_overview_and_modules distinguishes 2026-2027 (520) vs 2027-2028 (0) enrollments', async () => {
    const active = await executeRegisteredTool(
      'get_school_overview_and_modules',
      { module: 'overview', academic_year: '2026-2027' },
      { userRole: 'admin' }
    );
    assert.equal(active.ok, true);
    assert.equal(active.summary.enrolled_students, 520);

    const upcoming = await executeRegisteredTool(
      'get_school_overview_and_modules',
      { module: 'overview', academic_year: '2027-2028' },
      { userRole: 'admin' }
    );
    assert.equal(upcoming.ok, true);
    assert.equal(upcoming.summary.enrolled_students, 0);
  });

  await t.test('4. get_exam_results_summary filters accurately by academic_year', async () => {
    const prev = await executeRegisteredTool(
      'get_exam_results_summary',
      { academic_year: '2025-2026' },
      { userRole: 'admin' }
    );
    assert.equal(prev.ok, true);
    assert.equal(prev.summary.exam.academic_year, '2025-2026');

    const curr = await executeRegisteredTool(
      'get_exam_results_summary',
      { academic_year: '2026-2027' },
      { userRole: 'admin' }
    );
    assert.equal(curr.ok, true);
    assert.equal(curr.summary.exam.academic_year, '2026-2027');
  });

  await t.test('5. get_attendance_trends separates 2025-2026 (7 months) and 2026-2027 (5 months)', async () => {
    const prev = await executeRegisteredTool(
      'get_attendance_trends',
      { academic_year: '2025-2026' },
      { userRole: 'admin' }
    );
    assert.equal(prev.ok, true);
    assert.equal(prev.rows.length, 7);
    assert.equal(prev.rows[0].month, '2026-01');
    assert.equal(prev.rows[6].month, '2026-07');

    const curr = await executeRegisteredTool(
      'get_attendance_trends',
      { academic_year: '2026-2027' },
      { userRole: 'admin' }
    );
    assert.equal(curr.ok, true);
    assert.equal(curr.rows.length, 5);
    assert.equal(curr.rows[0].month, '2026-08');
    assert.equal(curr.rows[4].month, '2026-12');
  });

  await t.test('6. get_monthly_fee_collection reconciles year-specific fee totals', async () => {
    const prev = await executeRegisteredTool(
      'get_monthly_fee_collection',
      { academic_year: '2025-2026' },
      { userRole: 'admin' }
    );
    assert.equal(prev.ok, true);
    assert.equal(Number(prev.summary.total_billed), 1749676);
    assert.equal(Number(prev.summary.total_collected), 1749676);

    const curr = await executeRegisteredTool(
      'get_monthly_fee_collection',
      { academic_year: '2026-2027' },
      { userRole: 'admin' }
    );
    assert.equal(curr.ok, true);
    assert.equal(Number(curr.summary.total_billed), 1841600);
    assert.equal(Number(curr.summary.total_collected), 1519450);
  });

  t.after(async () => {
    await Promise.allSettled([
      academicPool?.end?.(),
      attendancePool?.end?.(),
      financePool?.end?.(),
    ]);
  });
});
