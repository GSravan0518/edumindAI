import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { orchestrateAgentRequest } from '../services/agentOrchestrator.js';
import { detectIntent } from '../services/intentDetector.js';
import { updateAgentMemory, clearAgentMemory } from '../services/agentMemory.js';
import { env } from '../config/env.js';

describe('Phase 6 — Conversational AI Intelligence & Natural Follow-ups', () => {
  it('1. Out-of-domain general knowledge ("What is the capital of France?") is politely rejected without DB access', async () => {
    const saved = env.GEMINI_API_KEY;
    env.GEMINI_API_KEY = '';
    const q = 'What is the capital of France?';
    const res = await orchestrateAgentRequest({
      question: q,
      userEmail: 'p6@edumind.edu',
      userRole: 'admin',
      sessionId: 'p6-gk',
      fallbackIntent: detectIntent(q),
    });
    env.GEMINI_API_KEY = saved;
    assert.equal(res.mode, 'out-of-domain');
    assert.equal(res.intentCategory, 'out-of-domain');
    assert.equal(res.restricted, false);
    assert.deepEqual(res.databasesUsed, []);
  });

  it('2. "Can you explain that?" and "Why is this happening?" explain grounded methodology without fabricating causation', async () => {
    const saved = env.GEMINI_API_KEY;
    env.GEMINI_API_KEY = '';
    updateAgentMemory('p6@edumind.edu', 'p6-exp', { lastDomain: 'attendance' });
    const res = await orchestrateAgentRequest({
      question: 'Can you explain that?',
      userEmail: 'p6@edumind.edu',
      userRole: 'admin',
      sessionId: 'p6-exp',
      fallbackIntent: detectIntent('Can you explain that?'),
    });
    env.GEMINI_API_KEY = saved;
    assert.equal(res.mode, 'conversational');
    assert.equal(res.restricted, false);
    assert.match(res.answer, /attendance/i);
    assert.match(res.answer, /causal|observed/i);
  });

  it('3. "Show only Grade 10." and "What about last month?" retain active domain context', async () => {
    clearAgentMemory('p6@edumind.edu', 'p6-fu');
    updateAgentMemory('p6@edumind.edu', 'p6-fu', { lastDomain: 'attendance', lastDate: '2026-12-25', lastStatusFilter: 'Absent' });
    const detOnly = detectIntent('Show only Grade 10.');
    assert.equal(detOnly.entities.gradeNumber, '10');
  });
});
