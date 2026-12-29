/**
 * Advanced Student Intelligence Service.
 *
 * Pure and DB-backed helpers for accurate ranking (competition ranking with
 * tie handling, excluding missing marks), exam-to-exam improvement, exam
 * comparisons, and side-by-side student comparisons.
 */

import { executeQuery } from '../config/databases.js';

/**
 * Standard competition ranking (1, 1, 3) descending by scoreKey.
 * Students with null/undefined/NaN scores are excluded (never ranked as 0).
 */
export function rankStudentsWithTies(rows = [], scoreKey = 'average_marks') {
  const valid = rows
    .filter((r) => r[scoreKey] !== null && r[scoreKey] !== undefined && Number.isFinite(Number(r[scoreKey])))
    .map((r) => ({ ...r, [scoreKey]: Number(r[scoreKey]) }))
    .sort((a, b) => b[scoreKey] - a[scoreKey]);

  let currentRank = 0;
  let lastScore = null;
  return valid.map((row, idx) => {
    if (lastScore === null || row[scoreKey] !== lastScore) {
      currentRank = idx + 1;
      lastScore = row[scoreKey];
    }
    return { ...row, rank: currentRank };
  });
}

/**
 * Computes improvement between an earlier exam and a later exam.
 * Only compares students who have valid scores in BOTH exams.
 */
export function computeExamImprovement(earlierRows = [], laterRows = []) {
  const earlierMap = new Map();
  for (const r of earlierRows) {
    if (r.avg_marks !== null && r.avg_marks !== undefined && Number.isFinite(Number(r.avg_marks))) {
      earlierMap.set(String(r.student_id), Number(r.avg_marks));
    }
  }

  const results = [];
  for (const r of laterRows) {
    const key = String(r.student_id);
    if (!earlierMap.has(key)) continue;
    const before = earlierMap.get(key);
    const after = Number(r.avg_marks);
    if (!Number.isFinite(after)) continue;
    const delta = Number((after - before).toFixed(2));
    results.push({
      student_id: r.student_id,
      student_name: r.student_name,
      class_name: r.class_name,
      previous_average: before,
      latest_average: after,
      improvement_delta: delta,
    });
  }

  return results.sort((a, b) => b.improvement_delta - a.improvement_delta);
}

/**
 * Fetches ranked students in a class (or school-wide / subject-specific) directly
 * from school_academic_db, preserving ties and excluding missing results.
 */
export async function getRankedStudents({ gradeNumber = null, section = null, subject = null, limit = 10, offset = 0 } = {}) {
  const conds = ['m.maximum_marks > 0', 'm.marks_obtained >= 0', 'm.marks_obtained <= m.maximum_marks'];
  const params = [];
  if (gradeNumber) {
    params.push(`%Grade ${gradeNumber}%`);
    conds.push(`c.class_name ILIKE $${params.length}`);
  }
  if (section) {
    params.push(section.toUpperCase());
    conds.push(`UPPER(sec.section_name) = $${params.length}`);
  }
  if (subject) {
    params.push(`%${subject}%`);
    conds.push(`sub.subject_name ILIKE $${params.length}`);
  }
  const whereSql = conds.length ? `WHERE ${conds.join(' AND ')} ` : '';

  const rows = await executeQuery(
    'academic',
    `SELECT s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name,
            ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks,
            SUM(m.marks_obtained)::float AS total_marks,
            SUM(m.maximum_marks)::float AS max_total,
            ROUND((SUM(m.marks_obtained)::numeric / NULLIF(SUM(m.maximum_marks), 0)) * 100, 2)::float AS percentage
     FROM students s
     JOIN classes c ON s.class_id = c.class_id
     JOIN sections sec ON s.section_id = sec.section_id
     JOIN marks m ON s.student_id = m.student_id
     JOIN subjects sub ON m.subject_id = sub.subject_id
     ${whereSql}
     GROUP BY s.student_id, s.admission_number, s.student_name, c.class_name, sec.section_name`,
    params
  );

  const ranked = rankStudentsWithTies(rows, 'average_marks');
  return {
    totalEvaluated: ranked.length,
    rankType: subject ? 'subject_rank' : section ? 'section_rank' : gradeNumber ? 'class_rank' : 'school_rank',
    methodology: 'Competition ranking (1,1,3) by average marks over valid exam entries; invalid or missing marks excluded.',
    rows: ranked.slice(offset, offset + limit),
    allRanked: ranked,
  };
}

/**
 * Compares the two most recent examinations in school_academic_db.
 */
export async function compareLastTwoExams({ gradeNumber = null } = {}) {
  const exams = await executeQuery(
    'academic',
    `SELECT exam_id, exam_name, TO_CHAR(exam_date, 'YYYY-MM-DD') AS exam_date
     FROM exams
     ORDER BY exam_date DESC
     LIMIT 2`
  );

  if (exams.length < 2) {
    return { insufficientData: true, message: 'At least two recorded examinations are required for a comparison.' };
  }

  const [latestExam, prevExam] = exams;
  const gradeJoin = gradeNumber ? 'JOIN students s ON m.student_id = s.student_id JOIN classes c ON s.class_id = c.class_id' : '';
  const gradeWhere = gradeNumber ? `AND c.class_name ILIKE $2` : '';

  const fetchExamStats = async (examId) => {
    const params = gradeNumber ? [examId, `%Grade ${gradeNumber}%`] : [examId];
    const [agg] = await executeQuery(
      'academic',
      `SELECT COUNT(DISTINCT m.student_id)::int AS students_evaluated,
              ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks,
              ROUND((SUM(CASE WHEN m.marks_obtained >= 40 THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS pass_rate
       FROM marks m
       ${gradeJoin}
       WHERE m.exam_id = $1 ${gradeWhere}`,
      params
    );
    return agg || { students_evaluated: 0, average_marks: 0, pass_rate: 0 };
  };

  const fetchPerStudent = async (examId) => {
    const params = gradeNumber ? [examId, `%Grade ${gradeNumber}%`] : [examId];
    return executeQuery(
      'academic',
      `SELECT s.student_id, s.student_name, c.class_name,
              ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS avg_marks
       FROM marks m
       JOIN students s ON m.student_id = s.student_id
       JOIN classes c ON s.class_id = c.class_id
       WHERE m.exam_id = $1 ${gradeWhere}
       GROUP BY s.student_id, s.student_name, c.class_name`,
      params
    );
  };

  const [prevStats, latestStats, prevRows, latestRows] = await Promise.all([
    fetchExamStats(prevExam.exam_id),
    fetchExamStats(latestExam.exam_id),
    fetchPerStudent(prevExam.exam_id),
    fetchPerStudent(latestExam.exam_id),
  ]);

  const improvements = computeExamImprovement(prevRows, latestRows);

  return {
    insufficientData: false,
    previousExam: { ...prevExam, ...prevStats },
    latestExam: { ...latestExam, ...latestStats },
    averageDelta: Number((latestStats.average_marks - prevStats.average_marks).toFixed(2)),
    topImprovers: improvements.slice(0, 5),
    declining: [...improvements].reverse().slice(0, 5).filter((r) => r.improvement_delta < 0),
  };
}

/**
 * Side-by-side comparison of two students using live DB records.
 */
export async function compareTwoStudents(studentA, studentB) {
  const fetchOne = async (s) => {
    const [marksRows, attRows] = await Promise.all([
      executeQuery(
        'academic',
        `SELECT ROUND(AVG(marks_obtained)::numeric, 2)::float AS average_marks,
                SUM(marks_obtained)::float AS total_marks,
                SUM(maximum_marks)::float AS max_total
         FROM marks WHERE student_id = $1`,
        [s.student_id]
      ),
      executeQuery(
        'attendance',
        `SELECT COUNT(*)::int AS total_sessions,
                SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::int AS present_sessions,
                SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END)::int AS absent_sessions,
                ROUND((SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS attendance_percentage
         FROM student_attendance WHERE student_id = $1`,
        [s.student_id]
      ),
    ]);
    return {
      student_id: s.student_id,
      admission_number: s.admission_number,
      student_name: s.student_name,
      average_marks: marksRows[0]?.average_marks ?? null,
      total_marks: marksRows[0]?.total_marks ?? null,
      max_total: marksRows[0]?.max_total ?? null,
      attendance_percentage: attRows[0]?.attendance_percentage ?? null,
      present_sessions: attRows[0]?.present_sessions ?? 0,
      absent_sessions: attRows[0]?.absent_sessions ?? 0,
      total_sessions: attRows[0]?.total_sessions ?? 0,
    };
  };

  const [a, b] = await Promise.all([fetchOne(studentA), fetchOne(studentB)]);
  return [a, b];
}

/**
 * Ranks subjects by average examination marks across the school or a grade.
 */
export async function getSubjectPerformanceRanking({ gradeNumber = null, direction = 'desc' } = {}) {
  const params = [];
  let gradeWhere = '';
  if (gradeNumber) {
    params.push(`%Grade ${gradeNumber}%`);
    gradeWhere = 'WHERE c.class_name ILIKE $1';
  }
  const order = direction === 'asc' ? 'ASC' : 'DESC';
  const rows = await executeQuery(
    'academic',
    `SELECT sub.subject_id, sub.subject_name,
            COUNT(m.mark_id)::int AS total_entries,
            ROUND(AVG((m.marks_obtained::numeric / NULLIF(m.maximum_marks, 0)) * 100), 2)::float AS average_percentage,
            ROUND(AVG(m.marks_obtained)::numeric, 2)::float AS average_marks,
            ROUND(MAX(m.marks_obtained)::numeric, 2)::float AS highest_mark,
            ROUND(MIN(m.marks_obtained)::numeric, 2)::float AS lowest_mark
     FROM marks m
     JOIN subjects sub ON m.subject_id = sub.subject_id
     JOIN students s ON m.student_id = s.student_id
     JOIN classes c ON s.class_id = c.class_id
     ${gradeWhere}
     GROUP BY sub.subject_id, sub.subject_name
     ORDER BY average_percentage ${order}, sub.subject_name ASC`,
    params
  );
  return rows;
}
