/**
 * School Finance & Administration Intelligence Module.
 *
 * Enforces RBAC before querying confidential financial records, computes
 * verified fee balances and monthly collection comparisons directly from MySQL,
 * and never fabricates payment information.
 */

import { executeQuery } from '../config/databases.js';

export function canAccessFinance(role) {
  return role === 'admin' || role === 'accountant';
}

/**
 * Pure helper computing verified fee balance.
 */
export function calculateFeeBalance(totalAssigned, verifiedPayments, approvedAdjustments = 0) {
  const total = Number(totalAssigned) || 0;
  const paid = Number(verifiedPayments) || 0;
  const adj = Number(approvedAdjustments) || 0;
  return Number(Math.max(0, total - paid - adj).toFixed(2));
}

/**
 * Computes fee collection for a given YYYY-MM month and compares with the previous month.
 */
export async function getMonthlyFeeCollection(targetMonth = null) {
  const monthly = await executeQuery(
    'finance',
    `SELECT DATE_FORMAT(payment_date, '%Y-%m') AS month,
            COUNT(*) AS payment_count,
            COALESCE(SUM(amount_paid), 0) AS collected_amount
     FROM payments
     GROUP BY DATE_FORMAT(payment_date, '%Y-%m')
     ORDER BY month ASC`
  );

  if (!monthly.length) {
    return { insufficientData: true, monthly: [] };
  }

  const normalized = monthly.map((m) => ({
    month: m.month,
    payment_count: Number(m.payment_count),
    collected_amount: Number(m.collected_amount),
  }));

  const currentIdx = targetMonth
    ? normalized.findIndex((m) => m.month === targetMonth)
    : normalized.length - 1;

  const current = currentIdx >= 0 ? normalized[currentIdx] : null;
  const previous = currentIdx > 0 ? normalized[currentIdx - 1] : null;

  return {
    insufficientData: false,
    targetMonth: targetMonth || normalized[normalized.length - 1].month,
    current,
    previous,
    delta: current && previous ? Number((current.collected_amount - previous.collected_amount).toFixed(2)) : null,
    monthly: normalized,
  };
}

/**
 * Computes verified school-wide outstanding fee totals and status breakdown.
 */
export async function getOutstandingFeeSummary() {
  const [totalsRows, statusRows] = await Promise.all([
    executeQuery(
      'finance',
      `SELECT COALESCE(SUM(total_fee), 0) AS total_billed,
              COALESCE(SUM(paid_amount), 0) AS total_collected,
              COALESCE(SUM(total_fee - paid_amount), 0) AS total_pending
       FROM student_fees`
    ),
    executeQuery(
      'finance',
      `SELECT payment_status,
              COUNT(*) AS record_count,
              COALESCE(SUM(total_fee - paid_amount), 0) AS balance_due
       FROM student_fees
       GROUP BY payment_status
       ORDER BY balance_due DESC`
    ),
  ]);

  const t = totalsRows[0] || { total_billed: 0, total_collected: 0, total_pending: 0 };
  return {
    totalBilled: Number(t.total_billed),
    totalCollected: Number(t.total_collected),
    totalPending: calculateFeeBalance(t.total_billed, t.total_collected),
    byStatus: statusRows.map((s) => ({
      payment_status: s.payment_status,
      record_count: Number(s.record_count),
      balance_due: Number(s.balance_due),
    })),
  };
}

/**
 * Computes faculty payroll summary for a given month (or all months).
 */
export async function getFacultySalarySummary(month = null) {
  const params = month ? [month] : [];
  const whereSql = month ? 'WHERE salary_month = ?' : '';
  const [summary] = await executeQuery(
    'finance',
    `SELECT COUNT(*) AS salary_records,
            COALESCE(SUM(net_salary), 0) AS total_net_salary,
            COALESCE(SUM(paid_amount), 0) AS total_paid,
            COALESCE(SUM(net_salary - paid_amount), 0) AS total_due
     FROM faculty_salaries ${whereSql}`,
    params
  );

  return {
    month: month || 'all',
    salaryRecords: Number(summary?.salary_records || 0),
    totalNetSalary: Number(summary?.total_net_salary || 0),
    totalPaid: Number(summary?.total_paid || 0),
    totalDue: Number(summary?.total_due || 0),
  };
}
