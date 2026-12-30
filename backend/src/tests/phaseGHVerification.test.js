import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyAgentResult } from '../services/agentVerifier.js';
import { getAgentMemory, updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';

test('Phase G & H — Academic-Year Memory Isolation & Verifier Consistency', async (t) => {
  await t.test('1. Verifier passes when rows match expectedAcademicYear', () => {
    const res = verifyAgentResult({
      question: 'Fee collection for 2025-2026',
      rows: [{ academic_year: '2025-2026', total_collected: 1749676 }],
      answer: 'Total collected in 2025-2026 was $1,749,676.',
      expectedAcademicYear: '2025-2026',
      isYearComparison: false,
    });
    assert.equal(res.passed, true);
    assert.equal(res.warnings.length, 0);
  });

  await t.test('2. Verifier flags cross-year mixing when single academic year is expected', () => {
    const res = verifyAgentResult({
      question: 'Fee collection for 2025-2026',
      rows: [
        { academic_year: '2025-2026', total_collected: 1749676 },
        { academic_year: '2026-2027', total_collected: 1519450 },
      ],
      answer: 'Collected $1,749,676 and $1,519,450.',
      expectedAcademicYear: '2025-2026',
      isYearComparison: false,
    });
    assert.equal(res.passed, false);
    assert.match(res.warnings[0], /Expected academic year 2025-2026/);
  });

  await t.test('3. Verifier permits multiple years when isYearComparison is true', () => {
    const res = verifyAgentResult({
      question: 'Compare 2025-2026 and 2026-2027 fee collection',
      rows: [
        { academic_year: '2025-2026', total_collected: 1749676 },
        { academic_year: '2026-2027', total_collected: 1519450 },
      ],
      answer: 'Compared 2025-2026 ($1,749,676) and 2026-2027 ($1,519,450).',
      expectedAcademicYear: '2025-2026',
      isYearComparison: true,
    });
    assert.equal(res.passed, true);
  });

  await t.test('4. agentMemory isolates lastAcademicYear across concurrent users', () => {
    clearAgentMemory('userA@edumind.edu', 'sess-1');
    clearAgentMemory('userB@edumind.edu', 'sess-1');

    updateAgentMemory('userA@edumind.edu', 'sess-1', { lastAcademicYear: '2025-2026', lastAcademicYearId: 2 });
    updateAgentMemory('userB@edumind.edu', 'sess-1', { lastAcademicYear: '2026-2027', lastAcademicYearId: 3 });

    assert.equal(getAgentMemory('userA@edumind.edu', 'sess-1').lastAcademicYear, '2025-2026');
    assert.equal(getAgentMemory('userB@edumind.edu', 'sess-1').lastAcademicYear, '2026-2027');
  });
});
