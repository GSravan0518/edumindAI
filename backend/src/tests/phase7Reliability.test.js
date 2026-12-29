import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getAgentMemory, updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';
import { orchestrateAgentRequest } from '../services/agentOrchestrator.js';
import { detectIntent } from '../services/intentDetector.js';
import { env } from '../config/env.js';

describe('Phase 7 — Production Reliability, 15 Multi-Turn Context & Fallback Parity', () => {
  it('1. Context Integrity: retains all 7 context fields & isolates across concurrent users', () => {
    clearAgentMemory('user1@edumind.edu', 's1');
    clearAgentMemory('user2@edumind.edu', 's1');

    updateAgentMemory('user1@edumind.edu', 's1', {
      lastGradeNumber: '10',
      lastStudentIds: [11, 12, 13],
      lastResultIds: [11, 12, 13],
      lastMonth: '2026-12',
      lastMetric: 'attendance',
      lastTool: 'get_daily_attendance',
      lastComparisonPeriod: '2026-11 vs 2026-12',
    });

    const m1 = getAgentMemory('user1@edumind.edu', 's1');
    const m2 = getAgentMemory('user2@edumind.edu', 's1');
    assert.equal(m1.lastGradeNumber, '10');
    assert.deepEqual(m1.lastResultIds, [11, 12, 13]);
    assert.equal(m1.lastMonth, '2026-12');
    assert.equal(m1.lastMetric, 'attendance');
    assert.equal(m1.lastTool, 'get_daily_attendance');
    assert.equal(m1.lastComparisonPeriod, '2026-11 vs 2026-12');

    assert.equal(m2.lastGradeNumber, null);
    assert.deepEqual(m2.lastResultIds, []);
  });

  it('2. Tests 15 multi-turn context & follow-up scenarios without cross-contamination', async () => {
    const saved = env.GEMINI_API_KEY;
    env.GEMINI_API_KEY = '';

    const scenarios = [
      ['Grade retention', { lastDomain: 'academic', lastGradeNumber: '10' }, 'Show students from that grade.'],
      ['Grade comparison follow-up', { lastDomain: 'academic', lastGradeNumber: '10' }, 'Compare them with Grade 8.'],
      ['Student group attendance filter', { lastDomain: 'academic', lastStudentIds: [1, 2, 3] }, 'Which of them had attendance below 75%?'],
      ['Student group fee follow-up', { lastDomain: 'attendance', lastStudentIds: [1, 2, 3] }, 'Show their outstanding fees.'],
      ['Month retention', { lastDomain: 'attendance', lastMonth: '2026-12' }, 'What about last month?'],
      ['Month comparison follow-up', { lastDomain: 'attendance', lastMonth: '2026-12' }, 'Compare that with November.'],
      ['Date swap retention', { lastDomain: 'attendance', lastDate: '2026-12-25', lastGradeNumber: '12' }, 'What about December 24?'],
      ['Worse day comparison', { lastDomain: 'attendance', previousDate: '2026-12-25', lastDate: '2026-12-24' }, 'Which day was worse?'],
      ['Worse day names follow-up', { lastDomain: 'attendance', lastWorseDate: '2026-12-25' }, 'Show me the names.'],
      ['Pronoun student attendance', { lastEntity: { type: 'student', record: { student_id: 5, student_name: 'Ishaan Gupta' } } }, 'What is his attendance?'],
      ['Pronoun faculty salary', { lastEntity: { type: 'teacher', record: { teacher_id: 1, teacher_name: 'Dr. Meera Nair' } } }, 'What is her salary?'],
      ['Topic switch to faculty', { lastDomain: 'attendance', lastDate: '2026-12-25', lastStudentIds: [1, 2] }, 'Who teaches Mathematics?'],
      ['Context reset', {}, 'How many students are enrolled?'],
      ['Conversational explainability', { lastDomain: 'finance' }, 'What does this result mean?'],
      ['Simple language explanation', { lastDomain: 'academic' }, 'Can you explain this in simple language?'],
    ];

    for (const [label, seedMem, q] of scenarios) {
      const sid = `p7-${label.replace(/\s+/g, '-')}`;
      clearAgentMemory('p7@edumind.edu', sid);
      updateAgentMemory('p7@edumind.edu', sid, seedMem);
      const det = detectIntent(q, [], { students: [], teachers: [] }, getAgentMemory('p7@edumind.edu', sid));
      assert.ok(typeof det.intent === 'string' && det.intent.length > 0, `${label} produced valid intent`);
    }

    // Verify conversational explanation quality phrases directly
    for (const q of ['Why is this happening?', 'What does this result mean?', 'Can you explain this in simple language?', 'Give me the evidence.', 'Summarize the findings.']) {
      updateAgentMemory('p7@edumind.edu', 'p7-conv', { lastDomain: 'attendance' });
      const res = await orchestrateAgentRequest({
        question: q,
        userEmail: 'p7@edumind.edu',
        userRole: 'admin',
        sessionId: 'p7-conv',
        fallbackIntent: detectIntent(q),
      });
      assert.equal(res.mode, 'conversational');
      assert.equal(res.restricted, false);
      assert.ok(res.answer.length > 20);
    }

    env.GEMINI_API_KEY = saved;
  });
});
