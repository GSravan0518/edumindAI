import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIntent, extractAcademicYearFilter } from '../services/intentDetector.js';
import { processNaturalLanguageQuery } from '../services/aiService.js';

test('Phase D — Semantic Intent, Academic-Year Extraction & Domain Gate', async (t) => {
  await t.test('1. Extracts explicit, shorthand, relative, and comparison academic years', () => {
    assert.deepEqual(extractAcademicYearFilter('Show exam marks for 2025-2026'), {
      yearName: '2025-2026',
      academicYearId: 2,
      mode: 'explicit',
      isYearComparison: false,
      comparisonYears: [],
    });
    assert.deepEqual(extractAcademicYearFilter('Enrollment in 2026-27'), {
      yearName: '2026-2027',
      academicYearId: 3,
      mode: 'explicit',
      isYearComparison: false,
      comparisonYears: [],
    });
    assert.equal(extractAcademicYearFilter('Fee collection last academic year').yearName, '2025-2026');
    assert.equal(extractAcademicYearFilter('Upcoming academic year plans').yearName, '2027-2028');
    assert.equal(extractAcademicYearFilter('Current academic year enrollment').yearName, '2026-2027');

    const cmp = extractAcademicYearFilter('Compare 2025-2026 and 2026-2027 fee collection');
    assert.equal(cmp.isYearComparison, true);
    assert.deepEqual(cmp.comparisonYears, ['2025-2026', '2026-2027']);
  });

  await t.test('2. Enrollment paraphrases route to student_count without predefined keyword lock-in', () => {
    for (const q of [
      'How many students are there?',
      "What's our student strength?",
      'Tell me the current enrollment.',
      'How many students are registered?',
    ]) {
      const res = detectIntent(q);
      assert.equal(res.intent, 'student_count', `Expected student_count for: ${q}`);
      assert.deepEqual(res.databases, ['academic']);
    }
  });

  await t.test('3. Context academic year carries over only to contextual follow-ups', () => {
    const followUp = detectIntent('What about fees for that year?', [], {}, { lastAcademicYear: '2025-2026' });
    assert.equal(followUp.entities.academicYear, '2025-2026');
    assert.equal(followUp.entities.academicYearId, 2);

    const fresh = detectIntent('Show students with pending fees', [], {}, { lastAcademicYear: '2025-2026' });
    assert.equal(fresh.entities.academicYear, null);
  });

  await t.test('4. Strict domain gate rejects out-of-domain queries without DB execution', async () => {
    const out = await processNaturalLanguageQuery('Write a Python binary search function', () => {}, [], {
      email: 'admin@edumind.edu',
      role: 'admin',
    });
    assert.equal(out.mode, 'out-of-domain');
    assert.equal(out.databaseExecuted, false);
    assert.match(out.answer, /EduMind AI, designed to assist with school-related information/i);
  });
});
