import { executeQuery as defaultExecuteQuery } from '../config/databases.js';

/**
 * Pure risk scoring engine combining Academic, Finance, and Attendance signals.
 * Produces a 0-100 composite score and actionable risk factors per student.
 */
export function computeStudentRiskProfiles(students, marksRows, feeRows, attendanceRows) {
  const marksMap = new Map();
  for (const m of marksRows) {
    const id = Number(m.student_id);
    if (!marksMap.has(id)) {
      marksMap.set(id, { total: 0, count: 0, minMark: Infinity, failingSubjects: [] });
    }
    const entry = marksMap.get(id);
    const score = Number(m.marks_obtained);
    entry.total += score;
    entry.count += 1;
    if (score < entry.minMark) entry.minMark = score;
    if (score < 40 && m.subject_name) {
      entry.failingSubjects.push(`${m.subject_name} (${score})`);
    }
  }

  const feeMap = new Map();
  for (const f of feeRows) {
    const id = Number(f.student_id);
    const balance = Math.max(0, Number(f.balance_due ?? Number(f.total_fee) - Number(f.paid_amount)));
    const prev = feeMap.get(id) || { balanceDue: 0, hasOverdue: false };
    feeMap.set(id, {
      balanceDue: prev.balanceDue + balance,
      hasOverdue: prev.hasOverdue || f.payment_status === 'Overdue',
    });
  }

  const attMap = new Map();
  for (const a of attendanceRows) {
    attMap.set(Number(a.student_id), Number(a.attendance_percentage));
  }

  const profiles = students.map((s) => {
    const id = Number(s.student_id);
    const marksInfo = marksMap.get(id);
    const avgMarks = marksInfo && marksInfo.count > 0 ? Number((marksInfo.total / marksInfo.count).toFixed(2)) : null;
    const minMark = marksInfo && marksInfo.minMark !== Infinity ? marksInfo.minMark : null;
    const failingSubjects = marksInfo?.failingSubjects || [];

    const feeInfo = feeMap.get(id) || { balanceDue: 0, hasOverdue: false };
    const attendancePct = attMap.has(id) ? attMap.get(id) : null;

    let riskScore = 0;
    const factors = [];

    if (attendancePct !== null) {
      if (attendancePct < 75) {
        riskScore += 35;
        factors.push(`Attendance ${attendancePct}% (< 75%)`);
      } else if (attendancePct < 85) {
        riskScore += 15;
        factors.push(`Attendance ${attendancePct}% (< 85%)`);
      }
    }

    if (failingSubjects.length > 0 || (avgMarks !== null && avgMarks < 40)) {
      riskScore += 35;
      factors.push(
        failingSubjects.length > 0
          ? `Failing in ${failingSubjects.join(', ')}`
          : `Average marks ${avgMarks} (< 40)`
      );
    } else if (avgMarks !== null && avgMarks < 60) {
      riskScore += 15;
      factors.push(`Low average marks ${avgMarks} (< 60)`);
    }

    if (feeInfo.balanceDue > 0) {
      riskScore += 30;
      factors.push(
        `${feeInfo.hasOverdue ? 'Overdue' : 'Pending'} fee balance: $${feeInfo.balanceDue.toLocaleString()}`
      );
    }

    riskScore = Math.min(100, riskScore);
    const riskLevel =
      riskScore >= 70 ? 'Critical' : riskScore >= 40 ? 'High' : riskScore >= 20 ? 'Moderate' : 'Low';

    return {
      student_id: id,
      admission_number: s.admission_number || '',
      student_name: s.student_name,
      class_name: s.class_name || '',
      section_name: s.section_name || '',
      parent_name: s.parent_name || '',
      contact_number: s.contact_number || '',
      attendance_percentage: attendancePct,
      average_marks: avgMarks,
      min_mark: minMark,
      balance_due: feeInfo.balanceDue,
      risk_score: riskScore,
      risk_level: riskLevel,
      factors,
    };
  });

  profiles.sort((a, b) => b.risk_score - a.risk_score || a.student_id - b.student_id);

  const summary = {
    totalEvaluated: profiles.length,
    critical: profiles.filter((p) => p.risk_level === 'Critical').length,
    high: profiles.filter((p) => p.risk_level === 'High').length,
    moderate: profiles.filter((p) => p.risk_level === 'Moderate').length,
    low: profiles.filter((p) => p.risk_level === 'Low').length,
  };

  return { summary, alerts: profiles };
}

/**
 * Queries all 3 relational databases in parallel and computes real-time student risk profiles.
 */
export async function getRealTimeRiskAlerts(executor = defaultExecuteQuery) {
  const [students, marksRows, feeRows, attendanceRows] = await Promise.all([
    executor(
      'academic',
      `SELECT s.student_id, s.admission_number, s.student_name, s.parent_name, s.contact_number,
              c.class_name, sec.section_name
       FROM students s
       JOIN classes c ON s.class_id = c.class_id
       JOIN sections sec ON s.section_id = sec.section_id`
    ),
    executor(
      'academic',
      `SELECT m.student_id, m.marks_obtained, sub.subject_name
       FROM marks m
       JOIN subjects sub ON m.subject_id = sub.subject_id`
    ),
    executor(
      'finance',
      `SELECT student_id, total_fee, paid_amount, (total_fee - paid_amount) AS balance_due, payment_status
       FROM student_fees`
    ),
    executor(
      'attendance',
      `SELECT student_id,
              ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_percentage
       FROM student_attendance
       GROUP BY student_id`
    ),
  ]);

  return computeStudentRiskProfiles(students, marksRows, feeRows, attendanceRows);
}
