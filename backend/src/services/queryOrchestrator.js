import { executeQuery as defaultExecuteQuery } from '../config/databases.js';
import { validateSql } from './sqlValidator.js';

/**
 * Joins rows from multiple database result sets on a shared key (e.g., student_id).
 * @param {Array<{ db: string, rows: Array<Record<string, any>> }>} resultSets
 * @param {string} joinKey
 * @param {'inner' | 'left'} joinType
 */
export function combineMultiDbResults(resultSets, joinKey, joinType = 'inner') {
  if (!resultSets.length) return [];
  if (resultSets.length === 1 || !joinKey) {
    return resultSets[0]?.rows || [];
  }

  // Build lookup maps for each subsequent result set
  const maps = resultSets.map((rs) => {
    const map = new Map();
    for (const row of rs.rows) {
      const keyVal = row[joinKey];
      if (keyVal !== undefined && keyVal !== null) {
        const k = String(keyVal);
        if (!map.has(k)) {
          map.set(k, row);
        } else {
          map.set(k, { ...map.get(k), ...row });
        }
      }
    }
    return map;
  });

  const primaryRows = resultSets[0].rows;
  const combined = [];
  const seenPrimary = new Map();

  for (const baseRow of primaryRows) {
    const keyVal = baseRow[joinKey];
    if (keyVal === undefined || keyVal === null) continue;
    const k = String(keyVal);

    if (seenPrimary.has(k)) {
      const idx = seenPrimary.get(k);
      combined[idx] = { ...combined[idx], ...baseRow };
      continue;
    }

    let merged = { ...baseRow };
    let matchedAll = true;

    for (let i = 1; i < maps.length; i++) {
      const match = maps[i].get(k);
      if (!match) {
        matchedAll = false;
        if (joinType === 'inner') break;
      } else {
        merged = { ...merged, ...match };
      }
    }

    if (joinType === 'inner' && !matchedAll) continue;
    seenPrimary.set(k, combined.length);
    combined.push(merged);
  }

  return combined;
}

/**
 * Validates and executes a multi-database query plan.
 * @param {Object} plan
 * @param {Function} executor
 */
export async function executeQueryPlan(plan, executor = defaultExecuteQuery) {
  const queries = plan.queries || [];
  if (!queries.length) {
    return { queryLogs: [], combinedRows: [] };
  }

  const defaultLimit = queries.length > 1 && plan.joinKey ? 1000 : 100;
  const validated = queries.map((q) => {
    const check = validateSql(q.db, q.sql, { defaultLimit });
    if (!check.valid) {
      const err = new Error(`SQL validation failed for ${q.db}: ${check.error}`);
      err.statusCode = 400;
      throw err;
    }
    return { ...q, sql: check.sql };
  });

  const executed = await Promise.all(
    validated.map(async (q) => {
      const started = Date.now();
      const rows = await executor(q.db, q.sql);
      return {
        db: q.db,
        purpose: q.purpose || '',
        sql: q.sql,
        rowCount: rows.length,
        durationMs: Date.now() - started,
        rows,
      };
    })
  );

  const combinedRows = combineMultiDbResults(
    executed.map((e) => ({ db: e.db, rows: e.rows })),
    plan.joinKey || null,
    plan.joinType || 'inner'
  );

  const queryLogs = executed.map(({ db, purpose, sql, rowCount, durationMs }) => ({
    db,
    purpose,
    sql,
    rowCount,
    durationMs,
  }));

  return { queryLogs, combinedRows };
}
