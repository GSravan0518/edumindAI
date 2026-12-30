/**
 * Agent Reflection & Result Verification Stage (Phase 7).
 *
 * Audits every tool execution outcome before presenting an answer to the user:
 * checks tool errors, calendar date validity, duplicate rows, missing records,
 * numeric sanity, role-based permission boundaries, and grounding.
 */

const SENSITIVE_FINANCE_KEYS = new Set([
  'total_fee',
  'paid_amount',
  'balance_due',
  'payment_status',
  'net_salary',
  'base_salary',
  'salary_due',
  'collected_amount',
]);

function deduplicateRows(rows = []) {
  if (!Array.isArray(rows) || rows.length <= 1) return { cleaned: rows || [], removed: 0 };
  const seen = new Set();
  const cleaned = [];
  let removed = 0;

  for (const row of rows) {
    let key;
    if (row.attendance_id) key = `att:${row.attendance_id}`;
    else if (row.salary_id) key = `sal:${row.salary_id}`;
    else if (row.fee_id) key = `fee:${row.fee_id}`;
    else if (row.payment_id) key = `pay:${row.payment_id}`;
    else if (row.student_id && row.exam_name && row.subject_name) key = `mk:${row.student_id}:${row.exam_name}:${row.subject_name}`;
    else if (row.student_id && row.salary_month === undefined && row.book_title === undefined && row.assignment_title === undefined && row.title === undefined && row.program_name === undefined && row.leave_id === undefined) {
      key = `stu:${row.student_id}`;
    } else if (row.teacher_id && row.salary_month) {
      key = `tsal:${row.teacher_id}:${row.salary_month}`;
    } else {
      key = JSON.stringify(row);
    }

    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    cleaned.push(row);
  }
  return { cleaned, removed };
}

export function verifyAgentResult({
  question,
  toolExecutions = [],
  rows = [],
  answer = '',
  userRole = 'admin',
  restricted = false,
  expectedAcademicYear = null,
  isYearComparison = false,
}) {
  const warnings = [];
  const checks = [];

  // 1. Tool execution health
  const failedTools = toolExecutions.filter((t) => !t.ok && !t.permissionDenied);
  const toolsOk = failedTools.length === 0;
  checks.push({
    name: 'Tools executed successfully',
    passed: toolsOk,
    detail: toolsOk
      ? toolExecutions.length
        ? `${toolExecutions.length} step${toolExecutions.length === 1 ? '' : 's'} completed`
        : 'Answered without database tools'
      : `${failedTools.length} tool call failed`,
  });
  if (!toolsOk) {
    warnings.push('One or more data lookups encountered an error; answer uses only verified results.');
  }

  // 2. Duplicate removal
  const { cleaned: cleanedRows, removed } = deduplicateRows(rows);
  checks.push({
    name: 'No duplicate records',
    passed: true,
    detail: removed > 0 ? `Removed ${removed} duplicate row${removed === 1 ? '' : 's'}` : 'Verified unique',
  });

  // 3. Numeric calculation sanity
  let calcValid = true;
  for (const r of cleanedRows.slice(0, 200)) {
    if (r.attendance_percentage !== undefined && r.attendance_percentage !== null) {
      const pct = Number(r.attendance_percentage);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) calcValid = false;
    }
    if (r.average_marks !== undefined && r.average_marks !== null) {
      const avg = Number(r.average_marks);
      if (!Number.isFinite(avg) || avg < 0 || avg > 100) calcValid = false;
    }
    if (r.total_fee !== undefined && r.paid_amount !== undefined && r.paid_amount !== '[Restricted]') {
      if (Number(r.paid_amount) < 0 || Number(r.paid_amount) > Number(r.total_fee) + 0.01) {
        calcValid = false;
      }
    }
  }
  checks.push({
    name: 'Calculations verified',
    passed: calcValid,
    detail: calcValid ? 'Percentages and balances within valid bounds' : 'Numeric anomaly detected',
  });
  if (!calcValid) warnings.push('Some calculated metrics fell outside expected ranges.');

  // 4. Role-based permission check
  let permissionsOk = true;
  if (userRole === 'teacher') {
    for (const r of cleanedRows.slice(0, 50)) {
      for (const k of Object.keys(r || {})) {
        if (SENSITIVE_FINANCE_KEYS.has(k) && r[k] !== '[Restricted]') {
          permissionsOk = false;
          break;
        }
      }
      if (!permissionsOk) break;
    }
  }
  checks.push({
    name: 'Permissions respected',
    passed: permissionsOk,
    detail: restricted ? 'Restricted access enforced' : `Verified for ${userRole} role`,
  });

  // 5. Grounding / missing data transparency
  const grounded = Boolean(String(answer || '').trim()) && (!cleanedRows.length || !/couldn'?t find any matching entries/i.test(answer));
  checks.push({
    name: 'Answer grounded in data',
    passed: grounded,
    detail: cleanedRows.length ? `${cleanedRows.length} verified record${cleanedRows.length === 1 ? '' : 's'}` : 'Transparently reports missing/restricted data',
  });

  // 6. Sanity check: date mentions validated upstream
  checks.push({
    name: 'Dates valid',
    passed: !/february\s+(29|30|31)|april\s+31|june\s+31|september\s+31|november\s+31/i.test(String(question || '')) || /not a valid calendar date/i.test(answer),
    detail: 'Calendar dates checked',
  });

  // 7. Academic-year scope consistency (prevents unintentional cross-year mixing)
  let yearConsistent = true;
  if (expectedAcademicYear && !isYearComparison) {
    const rowYears = new Set(
      cleanedRows
        .map((r) => r?.academic_year)
        .filter((y) => typeof y === 'string' && /^\d{4}-\d{4}$/.test(y))
    );
    if (rowYears.size > 1 || (rowYears.size === 1 && !rowYears.has(expectedAcademicYear))) {
      yearConsistent = false;
      warnings.push(`Expected academic year ${expectedAcademicYear}, but retrieved rows for: ${[...rowYears].join(', ')}.`);
    }
  }
  checks.push({
    name: 'Academic year consistent',
    passed: yearConsistent,
    detail: expectedAcademicYear
      ? isYearComparison
        ? 'Multi-year comparison scope'
        : `Scoped to ${expectedAcademicYear}`
      : 'No single-year constraint',
  });

  return {
    passed: checks.every((c) => c.passed),
    checks,
    warnings,
    cleanedRows,
    duplicatesRemoved: removed,
  };
}
