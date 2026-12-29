import { executeQuery, isDemoMode } from '../config/databases.js';

const auditBuffer = [];
let auditTableReady = false;

async function ensureAuditTable() {
  if (auditTableReady || isDemoMode('academic')) return;
  try {
    await executeQuery(
      'academic',
      `CREATE TABLE IF NOT EXISTS ai_audit_logs (
        audit_id SERIAL PRIMARY KEY,
        user_email VARCHAR(120) NOT NULL,
        user_role VARCHAR(30) NOT NULL,
        question TEXT NOT NULL,
        databases_used TEXT,
        row_count INT NOT NULL DEFAULT 0,
        duration_ms INT NOT NULL DEFAULT 0,
        status VARCHAR(30) NOT NULL,
        blocked_reason TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    );
    auditTableReady = true;
  } catch {
    // Non-fatal; in-memory buffer still records logs
  }
}

export async function recordAuditEvent(entry) {
  const item = {
    ...entry,
    timestamp: new Date().toISOString(),
  };
  auditBuffer.unshift(item);
  if (auditBuffer.length > 200) auditBuffer.length = 200;

  if (!isDemoMode('academic')) {
    await ensureAuditTable();
    try {
      await executeQuery(
        'academic',
        `INSERT INTO ai_audit_logs (user_email, user_role, question, databases_used, row_count, duration_ms, status, blocked_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          entry.userEmail || 'anonymous',
          entry.role || 'unknown',
          entry.question || '',
          (entry.databasesUsed || []).join(','),
          entry.rowCount || 0,
          entry.durationMs || 0,
          entry.status || 'ok',
          entry.blockedReason || null,
        ]
      );
    } catch {
      // Non-fatal
    }
  }
}

export async function getAuditLogs(limit = 50) {
  if (!isDemoMode('academic')) {
    await ensureAuditTable();
    try {
      const rows = await executeQuery(
        'academic',
        `SELECT audit_id, user_email, user_role, question, databases_used, row_count, duration_ms, status, blocked_reason, created_at
         FROM ai_audit_logs
         ORDER BY audit_id DESC
         LIMIT $1`,
        [limit]
      );
      return rows;
    } catch {
      // Fallback to in-memory buffer
    }
  }
  return auditBuffer.slice(0, limit);
}
