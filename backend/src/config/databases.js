import pg from 'pg';
import mysql from 'mysql2/promise';
import { env } from './env.js';
import { executeDemoQuery } from './demoData.js';

const { Pool } = pg;

export function isDemoMode(dbKey) {
  if (process.env.USE_DEMO_DATA === 'true') return true;
  if (env.NODE_ENV !== 'production') return false;
  if (dbKey === 'academic') return !env.ACADEMIC_DB_URL;
  if (dbKey === 'finance') return !env.FINANCE_DB_URL;
  if (dbKey === 'attendance') return !env.ATTENDANCE_DB_URL;
  return false;
}

export const academicPool = env.ACADEMIC_DB_URL
  ? new Pool({ connectionString: env.ACADEMIC_DB_URL, ssl: env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false, statement_timeout: 10000 })
  : new Pool({
      host: env.ACADEMIC_DB_HOST,
      port: env.ACADEMIC_DB_PORT,
      database: env.ACADEMIC_DB_NAME,
      user: env.ACADEMIC_DB_USER,
      password: env.ACADEMIC_DB_PASSWORD,
      max: 10,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000,
    });

export const attendancePool = env.ATTENDANCE_DB_URL
  ? new Pool({ connectionString: env.ATTENDANCE_DB_URL, ssl: env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false, statement_timeout: 10000 })
  : new Pool({
      host: env.ATTENDANCE_DB_HOST,
      port: env.ATTENDANCE_DB_PORT,
      database: env.ATTENDANCE_DB_NAME,
      user: env.ATTENDANCE_DB_USER,
      password: env.ATTENDANCE_DB_PASSWORD,
      max: 10,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000,
    });

function buildMysqlPoolFromUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  parsed.searchParams.delete('ssl-mode');
  return mysql.createPool({
    uri: parsed.toString(),
    ssl: env.NODE_ENV === 'production' || /aivencloud|ssl/i.test(rawUrl) ? { rejectUnauthorized: false } : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    decimalNumbers: true,
    connectTimeout: 10000,
  });
}

export const financePool = env.FINANCE_DB_URL
  ? buildMysqlPoolFromUrl(env.FINANCE_DB_URL)
  : mysql.createPool({
      host: env.FINANCE_DB_HOST,
      port: env.FINANCE_DB_PORT,
      database: env.FINANCE_DB_NAME,
      user: env.FINANCE_DB_USER,
      password: env.FINANCE_DB_PASSWORD,
      waitForConnections: true,
      connectionLimit: 10,
      decimalNumbers: true,
      allowPublicKeyRetrieval: true,
      connectTimeout: 10000,
    });

/**
 * Execute a query against one of the three independent databases.
 * @param {'academic' | 'finance' | 'attendance'} dbKey
 * @param {string} sql
 * @param {Array} params
 */
export async function executeQuery(dbKey, sql, params = []) {
  if (isDemoMode(dbKey)) {
    return executeDemoQuery(dbKey, sql, params);
  }
  if (dbKey === 'academic') {
    const result = await academicPool.query(sql, params);
    return result.rows;
  }
  if (dbKey === 'attendance') {
    const result = await attendancePool.query(sql, params);
    return result.rows;
  }
  if (dbKey === 'finance') {
    const [rows] = await financePool.execute(sql, params);
    return rows;
  }
  throw new Error(`Unknown database key: ${dbKey}`);
}

export async function checkDatabaseHealth() {
  const checks = await Promise.allSettled([
    isDemoMode('academic') ? Promise.resolve('demo') : academicPool.query('SELECT 1 AS ok'),
    isDemoMode('finance') ? Promise.resolve('demo') : financePool.execute('SELECT 1 AS ok'),
    isDemoMode('attendance') ? Promise.resolve('demo') : attendancePool.query('SELECT 1 AS ok'),
  ]);

  return {
    school_academic_db: {
      engine: 'PostgreSQL',
      status: checks[0].status === 'fulfilled' ? 'connected' : 'disconnected',
      mode: isDemoMode('academic') ? 'demo' : 'live',
      error: checks[0].status === 'rejected' ? checks[0].reason.message : null,
    },
    school_finance_db: {
      engine: 'MySQL',
      status: checks[1].status === 'fulfilled' ? 'connected' : 'disconnected',
      mode: isDemoMode('finance') ? 'demo' : 'live',
      error: checks[1].status === 'rejected' ? checks[1].reason.message : null,
    },
    school_attendance_db: {
      engine: 'PostgreSQL',
      status: checks[2].status === 'fulfilled' ? 'connected' : 'disconnected',
      mode: isDemoMode('attendance') ? 'demo' : 'live',
      error: checks[2].status === 'rejected' ? checks[2].reason.message : null,
    },
  };
}
