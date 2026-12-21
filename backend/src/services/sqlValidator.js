import { DATABASE_SCHEMAS } from './schemaRegistry.js';

const FORBIDDEN_KEYWORDS = [
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'CREATE',
  'REPLACE', 'GRANT', 'REVOKE', 'EXEC', 'EXECUTE', 'CALL', 'MERGE',
  'INTO OUTFILE', 'INTO DUMPFILE', 'LOAD_FILE', 'PG_SLEEP', 'SLEEP',
  'BENCHMARK', 'COPY', 'VACUUM', 'ATTACH', 'DETACH',
];

/**
 * Validates that an AI-generated SQL query is strictly read-only, single-statement,
 * free of comments/dangerous functions, and only touches known tables in the target DB.
 *
 * @param {'academic' | 'finance' | 'attendance'} dbKey
 * @param {string} rawSql
 * @returns {{ valid: boolean, sql?: string, error?: string }}
 */
export function validateSql(dbKey, rawSql) {
  if (!DATABASE_SCHEMAS[dbKey]) {
    return { valid: false, error: `Invalid database key: ${dbKey}` };
  }

  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    return { valid: false, error: 'SQL query is empty.' };
  }

  let sql = rawSql.trim();
  // Strip a single trailing semicolon if present
  if (sql.endsWith(';')) {
    sql = sql.slice(0, -1).trim();
  }

  // Block multi-statement queries
  if (sql.includes(';')) {
    return { valid: false, error: 'Multiple SQL statements are not allowed.' };
  }

  // Block SQL comments
  if (/(--|\/\*|\*\/|#)/.test(sql)) {
    return { valid: false, error: 'SQL comments are not allowed.' };
  }

  // Must start with SELECT or WITH
  if (!/^(SELECT|WITH)\b/i.test(sql)) {
    return { valid: false, error: 'Only read-only SELECT or WITH queries are permitted.' };
  }

  // Strip string literals before checking forbidden keywords
  const withoutStrings = sql.replace(/'([^']|'')*'/g, "''");

  for (const kw of FORBIDDEN_KEYWORDS) {
    const regex = new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (regex.test(withoutStrings)) {
      return { valid: false, error: `Forbidden SQL keyword detected: ${kw}` };
    }
  }

  // Verify at least one allowed table from target DB is referenced (when FROM is present)
  const allowedTables = Object.keys(DATABASE_SCHEMAS[dbKey].tables);
  const fromMatches = [...withoutStrings.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi)];
  for (const match of fromMatches) {
    const tableName = match[1].toLowerCase();
    // Allow CTE names defined in WITH clauses
    const isCte = new RegExp(`\\bWITH\\s+(?:RECURSIVE\\s+)?${tableName}\\s+AS\\b`, 'i').test(withoutStrings) ||
      new RegExp(`,\\s*${tableName}\\s+AS\\s*\\(`, 'i').test(withoutStrings);
    if (!isCte && !allowedTables.includes(tableName)) {
      return {
        valid: false,
        error: `Table "${tableName}" does not exist in ${DATABASE_SCHEMAS[dbKey].dbName}.`,
      };
    }
  }

  // Enforce row limit if not already present
  if (!/\bLIMIT\s+\d+/i.test(withoutStrings)) {
    sql = `${sql} LIMIT 100`;
  }

  return { valid: true, sql };
}
