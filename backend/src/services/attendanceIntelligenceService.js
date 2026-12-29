/**
 * Attendance & Timetable Intelligence Engine.
 *
 * Uses actual attendance_sessions, student_attendance, teacher_attendance,
 * school_events (holidays), and teacher_subjects records. Never treats
 * missing attendance records as absences or assumes everyone was present.
 */

import { executeQuery } from '../config/databases.js';

export function getWeekdayName(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(y, m - 1, d).getDay()];
}

/**
 * Pure helper computing attendance percentage avoiding division by zero.
 */
export function calculateAttendancePercentage(presentCount, eligibleCount) {
  if (!eligibleCount || eligibleCount <= 0) return null;
  return Number(((presentCount / eligibleCount) * 100).toFixed(2));
}

/**
 * Detects maximum consecutive absence streak per student from ordered session rows.
 */
export function computeConsecutiveAbsences(records = [], minStreak = 2) {
  const byStudent = new Map();
  for (const r of records) {
    if (!byStudent.has(r.student_id)) byStudent.set(r.student_id, []);
    byStudent.get(r.student_id).push(r);
  }

  const flagged = [];
  for (const [studentId, list] of byStudent.entries()) {
    list.sort((a, b) => String(a.attendance_date).localeCompare(String(b.attendance_date)));
    let curStreak = 0;
    let maxStreak = 0;
    let lastDate = null;
    for (const r of list) {
      if (r.status === 'Absent') {
        curStreak += 1;
        if (curStreak > maxStreak) {
          maxStreak = curStreak;
          lastDate = String(r.attendance_date).slice(0, 10);
        }
      } else {
        curStreak = 0;
      }
    }
    if (maxStreak >= minStreak) {
      flagged.push({ student_id: studentId, max_consecutive_absences: maxStreak, last_absent_date: lastDate });
    }
  }
  return flagged.sort((a, b) => b.max_consecutive_absences - a.max_consecutive_absences);
}

/**
 * Retrieves an accurate daily attendance summary distinguishing recorded
 * attendance, holidays, weekends, and unrecorded school days.
 */
export async function getDailyAttendanceSummary(isoDate, { gradeNumber = null } = {}) {
  const dayName = getWeekdayName(isoDate);

  // Check school holiday calendar first
  let holiday = null;
  try {
    const hRows = await executeQuery(
      'academic',
      `SELECT title, description FROM school_events WHERE event_type = 'Holiday' AND event_date = $1 LIMIT 1`,
      [isoDate]
    );
    holiday = hRows[0] || null;
  } catch {
    // Non-fatal
  }

  if (holiday) {
    return { status: 'holiday', date: isoDate, dayName, holidayTitle: holiday.title, totalRecorded: 0 };
  }

  const params = [isoDate];
  let gradeFilter = '';
  if (gradeNumber) {
    const classRows = await executeQuery(
      'academic',
      `SELECT class_id FROM classes WHERE class_name ILIKE $1`,
      [`%Grade ${gradeNumber}%`]
    );
    if (!classRows.length) {
      return {
        status: 'unrecorded',
        date: isoDate,
        dayName,
        latestDate: null,
        totalRecorded: 0,
      };
    }
    const classIds = classRows.map((c) => Number(c.class_id));
    params.push(classIds);
    gradeFilter = ` AND s.class_id = ANY($${params.length}::int[])`;
  }

  const [countsRow, absentRows, latestRows] = await Promise.all([
    executeQuery(
      'attendance',
      `SELECT COUNT(sa.attendance_id)::int AS total_recorded,
              SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
              SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
              SUM(CASE WHEN sa.status = 'Late' THEN 1 ELSE 0 END)::int AS late_count,
              SUM(CASE WHEN sa.status = 'Excused' THEN 1 ELSE 0 END)::int AS excused_count
       FROM attendance_sessions s
       JOIN student_attendance sa ON s.session_id = sa.session_id
       WHERE s.attendance_date = $1${gradeFilter}`,
      params
    ),
    executeQuery(
      'attendance',
      `SELECT sa.student_id, sa.remarks
       FROM attendance_sessions s
       JOIN student_attendance sa ON s.session_id = sa.session_id
       WHERE s.attendance_date = $1${gradeFilter} AND sa.status = 'Absent'
       ORDER BY sa.student_id ASC
       LIMIT 100`,
      params
    ),
    executeQuery('attendance', `SELECT TO_CHAR(MAX(attendance_date), 'YYYY-MM-DD') AS latest_date FROM attendance_sessions`),
  ]);

  const counts = countsRow[0] || { total_recorded: 0, present_count: 0, absent_count: 0, late_count: 0, excused_count: 0 };
  const latestDate = latestRows[0]?.latest_date || null;

  if (!counts.total_recorded) {
    return {
      status: dayName === 'Saturday' || dayName === 'Sunday' ? 'weekend' : 'unrecorded',
      date: isoDate,
      dayName,
      latestDate,
      totalRecorded: 0,
    };
  }

  let absentStudents = [];
  if (absentRows.length) {
    const ids = absentRows.map((r) => Number(r.student_id));
    const names = await executeQuery(
      'academic',
      `SELECT s.student_id, s.student_name, c.class_name, sec.section_name
       FROM students s
       JOIN classes c ON s.class_id = c.class_id
       JOIN sections sec ON s.section_id = sec.section_id
       WHERE s.student_id = ANY($1::int[])`,
      [ids]
    );
    const nameMap = new Map(names.map((n) => [n.student_id, n]));
    absentStudents = absentRows.map((r) => ({
      student_id: r.student_id,
      student_name: nameMap.get(r.student_id)?.student_name || `Student #${r.student_id}`,
      class_name: nameMap.get(r.student_id)?.class_name || '',
      section_name: nameMap.get(r.student_id)?.section_name || '',
      remarks: r.remarks || '',
    }));
  }

  return {
    status: 'recorded',
    date: isoDate,
    dayName,
    totalRecorded: counts.total_recorded,
    presentCount: counts.present_count,
    absentCount: counts.absent_count,
    lateCount: counts.late_count,
    excusedCount: counts.excused_count,
    attendanceRate: calculateAttendancePercentage(counts.present_count, counts.total_recorded),
    allPresent: counts.absent_count === 0 && counts.late_count === 0,
    absentStudents,
  };
}

/**
 * Retrieves all students matching a specific attendance status (e.g., 'Present',
 * 'Absent', 'Late', 'Excused') on a given date, distinguishing holidays,
 * weekends, and unrecorded school days.
 */
export async function getStudentsByAttendanceStatus(isoDate, status = 'Present', { gradeNumber = null } = {}) {
  const summary = await getDailyAttendanceSummary(isoDate, { gradeNumber });
  if (summary.status !== 'recorded') {
    return { ...summary, students: [] };
  }

  const params = [isoDate, status];
  let gradeFilter = '';
  if (gradeNumber) {
    const classRows = await executeQuery(
      'academic',
      `SELECT class_id FROM classes WHERE class_name ILIKE $1`,
      [`%Grade ${gradeNumber}%`]
    );
    if (!classRows.length) {
      return { ...summary, students: [] };
    }
    params.push(classRows.map((c) => Number(c.class_id)));
    gradeFilter = ` AND s.class_id = ANY($${params.length}::int[])`;
  }

  const statusRows = await executeQuery(
    'attendance',
    `SELECT sa.student_id, sa.status, sa.remarks
     FROM attendance_sessions s
     JOIN student_attendance sa ON s.session_id = sa.session_id
     WHERE s.attendance_date = $1 AND sa.status = $2${gradeFilter}
     ORDER BY sa.student_id ASC`,
    params
  );

  let students = [];
  if (statusRows.length) {
    const ids = statusRows.map((r) => Number(r.student_id));
    const names = await executeQuery(
      'academic',
      `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
       FROM students s
       JOIN classes c ON s.class_id = c.class_id
       JOIN sections sec ON s.section_id = sec.section_id
       WHERE s.student_id = ANY($1::int[])`,
      [ids]
    );
    const nameMap = new Map(names.map((n) => [Number(n.student_id), n]));
    students = statusRows.map((r) => {
      const info = nameMap.get(Number(r.student_id));
      return {
        student_id: r.student_id,
        admission_number: info?.admission_number || '',
        student_name: info?.student_name || `Student #${r.student_id}`,
        class_name: info?.class_name || '',
        section_name: info?.section_name || '',
        status: r.status,
        remarks: r.remarks || '',
      };
    });
  }

  return { ...summary, students };
}

/**
 * Ranks students by recorded attendance percentage (ascending for least/lowest
 * or descending for highest/best), preserving ties accurately.
 */
export async function getStudentAttendanceExtremes({ gradeNumber = null, direction = 'asc', sortBy = 'attendance_percentage' } = {}) {
  const params = [];
  let classFilter = '';
  if (gradeNumber) {
    params.push(`%Grade ${gradeNumber}%`);
    classFilter = `WHERE c.class_name ILIKE $1`;
  }

  const studentRows = await executeQuery(
    'academic',
    `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name
     FROM students s
     JOIN classes c ON s.class_id = c.class_id
     JOIN sections sec ON s.section_id = sec.section_id
     ${classFilter}`,
    params
  );

  if (!studentRows.length) {
    return { totalEvaluated: 0, extremeValue: null, rows: [] };
  }

  const ids = studentRows.map((s) => Number(s.student_id));
  const attRows = await executeQuery(
    'attendance',
    `SELECT student_id,
            COUNT(*)::int AS total_sessions,
            SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::int AS present_sessions,
            SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
            ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_percentage
     FROM student_attendance
     WHERE student_id = ANY($1::int[])
     GROUP BY student_id`,
    [ids]
  );

  if (!attRows.length) {
    return { totalEvaluated: 0, extremeValue: null, rows: [] };
  }

  const studentMap = new Map(studentRows.map((s) => [Number(s.student_id), s]));
  const combined = attRows
    .map((a) => {
      const s = studentMap.get(Number(a.student_id));
      return {
        student_id: a.student_id,
        admission_number: s?.admission_number || '',
        student_name: s?.student_name || `Student #${a.student_id}`,
        class_name: s?.class_name || '',
        section_name: s?.section_name || '',
        total_sessions: a.total_sessions,
        present_sessions: a.present_sessions,
        absent_sessions: a.absent_sessions,
        attendance_percentage: Number(a.attendance_percentage),
      };
    })
    .filter((r) => Number.isFinite(r.attendance_percentage));

  const metricKey = sortBy === 'absent_count' ? 'absent_sessions' : 'attendance_percentage';
  combined.sort((a, b) =>
    direction === 'desc'
      ? b[metricKey] - a[metricKey]
      : a[metricKey] - b[metricKey]
  );

  const extremeValue = combined[0]?.[metricKey] ?? null;
  const tied = combined.filter((r) => r[metricKey] === extremeValue);

  return {
    totalEvaluated: combined.length,
    sortBy: metricKey,
    extremeValue,
    rows: tied,
  };
}

/**
 * Ranks attendance percentage by day, month, or class (grade), preserving ties
 * accurately across the full live attendance history.
 */
export async function getAttendanceExtremesByDimension({ groupBy = 'day', direction = 'asc', gradeNumber = null, date = null, sortBy = 'attendance_percentage' } = {}) {
  const params = [];
  const whereClauses = [];
  if (gradeNumber && groupBy !== 'class') {
    const classRows = await executeQuery(
      'academic',
      `SELECT class_id FROM classes WHERE class_name ILIKE $1`,
      [`%Grade ${gradeNumber}%`]
    );
    if (!classRows.length) return { totalEvaluated: 0, extremeValue: null, rows: [] };
    params.push(classRows.map((c) => Number(c.class_id)));
    whereClauses.push(`s.class_id = ANY($${params.length}::int[])`);
  }
  if (date && groupBy !== 'day' && groupBy !== 'month') {
    params.push(date);
    whereClauses.push(`s.attendance_date = $${params.length}::date`);
  }
  const classFilter = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

  let sql;
  if (groupBy === 'month') {
    sql = `
      SELECT TO_CHAR(s.attendance_date, 'YYYY-MM') AS period,
             COUNT(sa.attendance_id)::int AS total_records,
             SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
             SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
             ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(sa.attendance_id), 0)) * 100, 2)::float AS attendance_percentage
      FROM attendance_sessions s
      JOIN student_attendance sa ON s.session_id = sa.session_id
      ${classFilter}
      GROUP BY TO_CHAR(s.attendance_date, 'YYYY-MM')
    `;
  } else if (groupBy === 'class') {
    sql = `
      SELECT s.class_id,
             COUNT(sa.attendance_id)::int AS total_records,
             SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
             SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
             ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(sa.attendance_id), 0)) * 100, 2)::float AS attendance_percentage
      FROM attendance_sessions s
      JOIN student_attendance sa ON s.session_id = sa.session_id
      ${classFilter}
      GROUP BY s.class_id
    `;
  } else {
    sql = `
      SELECT TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS attendance_date,
             COUNT(sa.attendance_id)::int AS total_records,
             SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
             SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
             ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(sa.attendance_id), 0)) * 100, 2)::float AS attendance_percentage
      FROM attendance_sessions s
      JOIN student_attendance sa ON s.session_id = sa.session_id
      ${classFilter}
      GROUP BY s.attendance_date
    `;
  }

  let rows = await executeQuery('attendance', sql, params);
  if (!rows.length) return { totalEvaluated: 0, extremeValue: null, rows: [] };

  if (groupBy === 'class') {
    const classes = await executeQuery('academic', 'SELECT class_id, class_name FROM classes');
    const cMap = new Map(classes.map((c) => [Number(c.class_id), c.class_name]));
    rows = rows.map((r) => ({ ...r, class_name: cMap.get(Number(r.class_id)) || `Class #${r.class_id}` }));
  } else if (groupBy === 'day') {
    rows = rows.map((r) => ({ ...r, weekday: getWeekdayName(r.attendance_date) }));
  }

  const metricKey = sortBy === 'absent_count' ? 'absent_count' : 'attendance_percentage';
  rows.sort((a, b) =>
    direction === 'desc'
      ? Number(b[metricKey]) - Number(a[metricKey])
      : Number(a[metricKey]) - Number(b[metricKey])
  );

  const extremeValue = Number(rows[0][metricKey]);
  const tied = rows.filter((r) => Number(r[metricKey]) === extremeValue);

  return {
    totalEvaluated: rows.length,
    sortBy: metricKey,
    extremeValue,
    rows: tied,
  };
}

/**
 * Compares attendance summary metrics between two specific dates.
 */
export async function compareAttendanceBetweenDates(dateA, dateB, { gradeNumber = null } = {}) {
  const [summaryA, summaryB] = await Promise.all([
    getDailyAttendanceSummary(dateA, { gradeNumber }),
    getDailyAttendanceSummary(dateB, { gradeNumber }),
  ]);

  const rateA = typeof summaryA.attendanceRate === 'number' ? summaryA.attendanceRate : null;
  const rateB = typeof summaryB.attendanceRate === 'number' ? summaryB.attendanceRate : null;
  const rateDelta = rateA !== null && rateB !== null ? Number((rateB - rateA).toFixed(2)) : null;

  let worseDate = null;
  if (summaryA.status === 'recorded' && summaryB.status === 'recorded') {
    if (Number(summaryA.absentCount) > Number(summaryB.absentCount)) {
      worseDate = summaryA.date;
    } else if (Number(summaryB.absentCount) > Number(summaryA.absentCount)) {
      worseDate = summaryB.date;
    } else if (rateA !== null && rateB !== null && rateA !== rateB) {
      worseDate = rateA < rateB ? summaryA.date : summaryB.date;
    }
  }

  return {
    gradeNumber: gradeNumber || null,
    dateA: summaryA,
    dateB: summaryB,
    rateDelta,
    worseDate,
  };
}

/**
 * Monthly attendance summary trend from actual recorded sessions.
 */
export async function getMonthlyAttendanceSummary({ month = null } = {}) {
  const params = [];
  let where = '';
  if (month) {
    params.push(month);
    where = `WHERE TO_CHAR(s.attendance_date, 'YYYY-MM') = $1`;
  }
  return executeQuery(
    'attendance',
    `SELECT TO_CHAR(s.attendance_date, 'YYYY-MM') AS month,
            COUNT(*)::int AS total_records,
            SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::int AS present_count,
            SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_count,
            SUM(CASE WHEN sa.status = 'Late' THEN 1 ELSE 0 END)::int AS late_count,
            SUM(CASE WHEN sa.status = 'Excused' THEN 1 ELSE 0 END)::int AS excused_count,
            ROUND((SUM(CASE WHEN sa.status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_rate
     FROM student_attendance sa
     JOIN attendance_sessions s ON sa.session_id = s.session_id
     ${where}
     GROUP BY TO_CHAR(s.attendance_date, 'YYYY-MM')
     ORDER BY month ASC`,
    params
  );
}

/**
 * Returns actual teacher-subject-class assignments and clearly notes when
 * period-by-period bell timings / room schedules are not stored in the schema.
 */
export async function getClassOrTeacherSchedule({ gradeNumber = null, teacherId = null } = {}) {
  const conds = [];
  const params = [];
  if (gradeNumber) {
    params.push(`%Grade ${gradeNumber}%`);
    conds.push(`c.class_name ILIKE $${params.length}`);
  }
  if (teacherId) {
    params.push(Number(teacherId));
    conds.push(`t.teacher_id = $${params.length}`);
  }
  const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = await executeQuery(
    'academic',
    `SELECT c.class_name, sub.subject_name, t.teacher_name
     FROM teacher_subjects ts
     JOIN classes c ON ts.class_id = c.class_id
     JOIN subjects sub ON ts.subject_id = sub.subject_id
     JOIN teachers t ON ts.teacher_id = t.teacher_id
     ${whereSql}
     ORDER BY c.class_id ASC, sub.subject_name ASC`,
    params
  );
  return {
    hasPeriodTimings: false,
    note: 'Period-by-period bell timings and room numbers are not currently stored in the database. Here are the verified class, subject, and faculty assignments:',
    rows,
  };
}
