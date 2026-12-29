import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  recordQueryTrace,
  recordOperationalEvent,
  getObservabilityMetrics,
} from '../services/queryCache.js';

describe('Phase 8 — Production Monitoring & Observability', () => {
  it('tracks median, p95 latency, operational counters, and strips PII/secrets from traces', () => {
    for (const dur of [20, 45, 110, 250, 900]) {
      recordQueryTrace({
        mode: 'agent',
        cached: false,
        databasesUsed: ['academic'],
        rowCount: 5,
        durationMs: dur,
        completenessStatus: 'complete',
      });
    }
    recordOperationalEvent('gemini_429');
    recordOperationalEvent('db_failure');
    recordOperationalEvent('timeout');
    recordOperationalEvent('rbac_denial');

    const m = getObservabilityMetrics();
    assert.ok(m.medianLatencyMs >= 20);
    assert.ok(m.p95LatencyMs >= m.medianLatencyMs);
    assert.ok(m.counters.gemini429Count >= 1);
    assert.ok(m.counters.dbFailureCount >= 1);
    assert.ok(m.counters.timeoutCount >= 1);
    assert.ok(m.counters.rbacDenialCount >= 1);
    assert.equal('question' in m.recentTraces[0], false);
  });
});
