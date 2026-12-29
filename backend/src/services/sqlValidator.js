import pkg from 'node-sql-parser';
import { DATABASE_SCHEMAS } from './schemaRegistry.js';

const { Parser } = pkg;
const parser = new Parser();

const FORBIDDEN_KEYWORDS = [
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'CREATE',
  'REPLACE', 'GRANT', 'REVOKE', 'EXEC', 'EXECUTE', 'CALL', 'MERGE',
  'INTO OUTFILE', 'INTO DUMPFILE', 'LOAD_FILE', 'PG_SLEEP', 'SLEEP',
  'BENCHMARK', 'COPY', 'VACUUM', 'ATTACH', 'DETACH',
];

/**
 * Validates that an AI-generated SQL query is strictly read-only, single-statement,
 * free of comments/dangerous functions, and only touches known tables in the target DB
 * using an AST parser (node-sql-parser).
 *
 * @param {'academic' | 'finance' | 'attendance'} dbKey
 * @param {string} rawSql
 * @param {{ defaultLimit?: number }} [options]
 * @returns {{ valid: boolean, sql?: string, error?: string }}
 */
export function validateSql(dbKey, rawSql, { defaultLimit = 100 } = {}) {
  if (!DATABASE_SCHEMAS[dbKey]) {
    return { valid: false, error: `Invalid database key: ${dbKey}` };
  }

  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    return { valid: false, error: 'SQL query is empty.' };
  }

  let sql = rawSql.trim();
  if (sql.endsWith(';')) {
    sql = sql.slice(0, -1).trim();
  }

  // Strip string literals before checking comments, semicolons, or forbidden keywords
  const withoutStrings = sql.replace(/'([^']|'')*'/g, "''");

  if (withoutStrings.includes(';')) {
    return { valid: false, error: 'Multiple SQL statements are not allowed.' };
  }

  if (/(--|\/\*|\*\/|#)/.test(withoutStrings)) {
    return { valid: false, error: 'SQL comments are not allowed.' };
  }

  if (!/^(SELECT|WITH)\b/i.test(sql)) {
    return { valid: false, error: 'Only read-only SELECT or WITH queries are permitted.' };
  }

  for (const kw of FORBIDDEN_KEYWORDS) {
    const regex = new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(withoutStrings)) {
      return { valid: false, error: `Forbidden SQL keyword detected: ${kw}` };
    }
  }

  const dialect = DATABASE_SCHEMAS[dbKey].dialect === 'MySQL' ? 'MySQL' : 'PostgresQL';
  const allowedTables = Object.keys(DATABASE_SCHEMAS[dbKey].tables);

  try {
    const ast = parser.astify(sql, { database: dialect });
    const statements = Array.isArray(ast) ? ast : [ast];
    if (statements.length !== 1 || statements[0]?.type !== 'select') {
      return { valid: false, error: 'Only a single read-only SELECT statement is allowed.' };
    }

    const cteNames = new Set(
      (statements[0].with || []).map((w) => String(w.name?.value || w.name || '').toLowerCase()).filter(Boolean)
    );

    const tableEntries = parser.tableList(sql, { database: dialect });
    for (const entry of tableEntries) {
      const [op, , tbl] = entry.split('::');
      if (op && op.toLowerCase() !== 'select') {
        return { valid: false, error: `Unsupported SQL operation: ${op}` };
      }
      const tableName = (tbl || '').toLowerCase();
      if (tableName && !cteNames.has(tableName) && !allowedTables.includes(tableName)) {
        return {
          valid: false,
          error: `Table "${tableName}" does not exist in ${DATABASE_SCHEMAS[dbKey].dbName}.`,
        };
      }
    }
  } catch (err) {
    // Fallback table check if dialect-specific syntax (e.g., PostgreSQL ::numeric cast) isn't parsed by node-sql-parser
    const fromMatches = [...withoutStrings.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi)];
    for (const match of fromMatches) {
      const tableName = match[1].toLowerCase();
      const isCte = new RegExp(`\\bWITH\\s+(?:RECURSIVE\\s+)?${tableName}\\s+AS\\b`, 'i').test(withoutStrings) ||
        new RegExp(`,\\s*${tableName}\\s+AS\\s*\\(`, 'i').test(withoutStrings);
      if (!isCte && !allowedTables.includes(tableName)) {
        return {
          valid: false,
          error: `Table "${tableName}" does not exist in ${DATABASE_SCHEMAS[dbKey].dbName}.`,
        };
      }
    }
    // If syntax itself is broken in a way that isn't a :: cast, let DB or self-correction catch it, or reject obvious non-SELECT
    if (!fromMatches.length && /syntax/i.test(err.message)) {
      return { valid: false, error: `SQL syntax error: ${err.message}` };
    }
  }

  if (!/\bLIMIT\s+\d+/i.test(withoutStrings)) {
    sql = `${sql} LIMIT ${defaultLimit}`;
  } else {
    sql = sql.replace(/\bLIMIT\s+(\d+)\b/gi, (m, num) => (Number(num) > 1000 ? 'LIMIT 1000' : m));
  }

  return { valid: true, sql };
}
