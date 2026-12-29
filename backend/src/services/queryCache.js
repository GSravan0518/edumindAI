const DEFAULT_TTL_MS = 60_000;
const MAX_ENTRIES = 200;

const cache = new Map();
const traces = [];
const recentDurations = [];

const stats = {
  hits: 0,
  misses: 0,
  totalQueries: 0,
  totalDurationMs: 0,
  gemini429Count: 0,
  dbFailureCount: 0,
  timeoutCount: 0,
  failedWorkflowCount: 0,
  partialResultCount: 0,
  rbacDenialCount: 0,
  unexpectedErrorCount: 0,
};

export function getCachedQueryResult(key) {
  const normalized = key.trim().toLowerCase();
  const entry = cache.get(normalized);
  if (!entry) {
    stats.misses += 1;
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    cache.delete(normalized);
    stats.misses += 1;
    return null;
  }
  stats.hits += 1;
  return entry.value;
}

export function setCachedQueryResult(key, value, ttlMs = DEFAULT_TTL_MS) {
  const normalized = key.trim().toLowerCase();
  if (cache.size >= MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(normalized, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function recordOperationalEvent(type) {
  if (type === 'gemini_429') stats.gemini429Count += 1;
  else if (type === 'db_failure') stats.dbFailureCount += 1;
  else if (type === 'timeout') stats.timeoutCount += 1;
  else if (type === 'failed_workflow') stats.failedWorkflowCount += 1;
  else if (type === 'partial_result') stats.partialResultCount += 1;
  else if (type === 'rbac_denial') stats.rbacDenialCount += 1;
  else if (type === 'unexpected_error') stats.unexpectedErrorCount += 1;
}

export function recordQueryTrace(trace) {
  stats.totalQueries += 1;
  const dur = Number(trace.durationMs || 0);
  stats.totalDurationMs += dur;
  recentDurations.push(dur);
  if (recentDurations.length > 200) recentDurations.shift();

  if (trace.restricted) stats.rbacDenialCount += 1;
  if (trace.completenessStatus === 'partial') stats.partialResultCount += 1;
  if (trace.completenessStatus === 'failed') stats.failedWorkflowCount += 1;

  // Never log raw user credentials, tokens, or full PII in traces
  traces.unshift({
    mode: trace.mode,
    cached: Boolean(trace.cached),
    databasesUsed: trace.databasesUsed || [],
    rowCount: trace.rowCount ?? 0,
    durationMs: dur,
    completenessStatus: trace.completenessStatus || 'complete',
    timestamp: new Date().toISOString(),
  });
  if (traces.length > 50) traces.length = 50;
}

export function getObservabilityMetrics() {
  const sorted = [...recentDurations].sort((a, b) => a - b);
  const p95LatencyMs = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]
    : 0;
  const medianLatencyMs = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  return {
    cacheSize: cache.size,
    hits: stats.hits,
    misses: stats.misses,
    hitRate: stats.hits + stats.misses > 0
      ? Number(((stats.hits / (stats.hits + stats.misses)) * 100).toFixed(1))
      : 0,
    totalQueries: stats.totalQueries,
    avgDurationMs: stats.totalQueries > 0
      ? Math.round(stats.totalDurationMs / stats.totalQueries)
      : 0,
    medianLatencyMs,
    p95LatencyMs,
    counters: {
      gemini429Count: stats.gemini429Count,
      dbFailureCount: stats.dbFailureCount,
      timeoutCount: stats.timeoutCount,
      failedWorkflowCount: stats.failedWorkflowCount,
      partialResultCount: stats.partialResultCount,
      rbacDenialCount: stats.rbacDenialCount,
      unexpectedErrorCount: stats.unexpectedErrorCount,
    },
    recentTraces: traces.slice(0, 15),
  };
}
