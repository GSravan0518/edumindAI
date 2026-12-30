import test from 'node:test';
import assert from 'node:assert/strict';
import { academicPool, attendancePool, financePool, executeQuery, isDemoMode } from '../config/databases.js';

const skipLiveDb = isDemoMode('academic') || isDemoMode('attendance') || isDemoMode('finance');

test('Phase C — Multi-Academic-Year Integration Suite', { skip: skipLiveDb }, async (t) => {
  await t.test('1. Current academic year (2026-2027) is Active with 520 active enrollments', async () => {
    const years = await executeQuery(
      'academic',
      "SELECT academic_year_id, year_name, status FROM academic_years WHERE status = 'Active'"
    );
    assert.equal(years.length, 1);
    assert.equal(years[0].year_name, '2026-2027');
    assert.equal(years[0].academic_year_id, 3);

    const activeEnrollments = await executeQuery(
      'academic',
      "SELECT COUNT(*)::int AS cnt FROM student_enrollments WHERE academic_year_id = $1 AND enrollment_status = 'Active'",
      [years[0].academic_year_id]
    );
    assert.equal(activeEnrollments[0].cnt, 520);
  });

  await t.test('2. Previous academic year (2025-2026) is Completed', async () => {
    const rows = await executeQuery(
      'academic',
      "SELECT academic_year_id, year_name, start_date::text, end_date::text, status FROM academic_years WHERE year_name = '2025-2026'"
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].academic_year_id, 2);
    assert.equal(rows[0].status, 'Completed');
    assert.equal(rows[0].start_date, '2025-08-01');
    assert.equal(rows[0].end_date, '2026-07-31');
  });

  await t.test('3. Future academic year (2027-2028) is Upcoming with zero fabricated enrollments', async () => {
    const rows = await executeQuery(
      'academic',
      "SELECT academic_year_id, year_name, status FROM academic_years WHERE year_name = '2027-2028'"
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].academic_year_id, 4);
    assert.equal(rows[0].status, 'Upcoming');

    const futureEnrollments = await executeQuery(
      'academic',
      'SELECT COUNT(*)::int AS cnt FROM student_enrollments WHERE academic_year_id = 4'
    );
    assert.equal(futureEnrollments[0].cnt, 0);
  });

  await t.test('4. Multiple enrollments across years work without overwriting historical class', async () => {
    const client = await academicPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO student_enrollments (student_id, academic_year_id, class_id, section_id, enrollment_status, enrollment_date)
         VALUES (1, 4, 5, 1, 'Active', '2027-08-01')`
      );
      const res = await client.query(
        'SELECT academic_year_id, class_id, enrollment_status FROM student_enrollments WHERE student_id = 1 ORDER BY academic_year_id'
      );
      assert.equal(res.rows.length, 2);
      assert.equal(res.rows[0].academic_year_id, 3);
      assert.equal(res.rows[1].academic_year_id, 4);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  await t.test('5. Student promotion records year-to-year progression cleanly', async () => {
    const client = await academicPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO student_promotions (student_id, from_academic_year_id, to_academic_year_id, from_class_id, to_class_id, promotion_status)
         VALUES (1, 3, 4, 1, 2, 'Promoted')`
      );
      await client.query(
        "UPDATE student_enrollments SET enrollment_status = 'Promoted' WHERE student_id = 1 AND academic_year_id = 3"
      );
      const promo = await client.query(
        'SELECT promotion_status, from_class_id, to_class_id FROM student_promotions WHERE student_id = 1'
      );
      assert.equal(promo.rows.length, 1);
      assert.equal(promo.rows[0].promotion_status, 'Promoted');
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  await t.test('6. Historical attendance separates 2025-2026 (740 sessions) and 2026-2027 (540 sessions)', async () => {
    const byYear = await executeQuery(
      'attendance',
      `SELECT ay.year_name, COUNT(*)::int AS sessions
       FROM attendance_sessions s
       JOIN academic_years ay ON s.academic_year_id = ay.academic_year_id
       GROUP BY ay.year_name
       ORDER BY ay.year_name`
    );
    assert.deepEqual(byYear, [
      { year_name: '2025-2026', sessions: 740 },
      { year_name: '2026-2027', sessions: 540 },
    ]);
  });

  await t.test('7. Historical examinations and marks preserve exact academic_year_id attribution', async () => {
    const examsByYear = await executeQuery(
      'academic',
      `SELECT ay.year_name, COUNT(DISTINCT e.exam_id)::int AS exams, COUNT(m.mark_id)::int AS marks
       FROM exams e
       JOIN academic_years ay ON e.academic_year_id = ay.academic_year_id
       LEFT JOIN marks m ON m.exam_id = e.exam_id AND m.academic_year_id = e.academic_year_id
       GROUP BY ay.year_name
       ORDER BY ay.year_name`
    );
    assert.equal(examsByYear.length, 2);
    assert.equal(examsByYear[0].year_name, '2025-2026');
    assert.equal(examsByYear[0].exams, 4);
    assert.equal(examsByYear[1].year_name, '2026-2027');
    assert.equal(examsByYear[1].exams, 4);
    assert.equal(examsByYear[0].marks + examsByYear[1].marks, 16640);
  });

  await t.test('8. Year-specific fee obligations match fee_structures academic years', async () => {
    const mismatch = await executeQuery(
      'finance',
      `SELECT COUNT(*) AS cnt
       FROM student_fees sf
       JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
       WHERE sf.academic_year_id <> fs.academic_year_id OR sf.academic_year_id IS NULL`
    );
    assert.equal(Number(mismatch[0].cnt), 0);
  });

  await t.test('9. Payment attribution matches parent fee obligation academic_year_id', async () => {
    const mismatch = await executeQuery(
      'finance',
      `SELECT COUNT(*) AS cnt
       FROM payments p
       JOIN student_fees sf ON p.fee_id = sf.fee_id
       WHERE p.academic_year_id <> sf.academic_year_id OR p.academic_year_id IS NULL`
    );
    assert.equal(Number(mismatch[0].cnt), 0);
  });

  await t.test('10. Missing / ambiguous academic-year mappings remain NULL instead of fabricated', async () => {
    const crossBoundaryLeaves = await executeQuery(
      'attendance',
      'SELECT COUNT(*)::int AS cnt FROM leave_requests WHERE academic_year_id IS NULL'
    );
    assert.equal(crossBoundaryLeaves[0].cnt, 2);

    const unresolvedDiscounts = await executeQuery(
      'finance',
      'SELECT COUNT(*) AS cnt FROM discounts WHERE academic_year_id IS NULL'
    );
    assert.equal(Number(unresolvedDiscounts[0].cnt), 254);
  });

  await t.test('11. Duplicate enrollment prevention rejects duplicate (student_id, academic_year_id)', async () => {
    const client = await academicPool.connect();
    try {
      await client.query('BEGIN');
      await assert.rejects(
        () =>
          client.query(
            `INSERT INTO student_enrollments (student_id, academic_year_id, class_id, section_id, enrollment_status, enrollment_date)
             VALUES (1, 3, 1, 1, 'Active', '2026-08-01')`
          ),
        /duplicate key value violates unique constraint/i
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  await t.test('12. Cross-database academic_years registry is identical across all 3 DBs', async () => {
    const [ac, at, fn] = await Promise.all([
      executeQuery('academic', "SELECT academic_year_id, year_name, start_date::text, end_date::text, status FROM academic_years ORDER BY academic_year_id"),
      executeQuery('attendance', "SELECT academic_year_id, year_name, start_date::text, end_date::text, status FROM academic_years ORDER BY academic_year_id"),
      executeQuery('finance', "SELECT academic_year_id, year_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, status FROM academic_years ORDER BY academic_year_id"),
    ]);
    assert.deepEqual(ac, at);
    assert.deepEqual(ac, fn);
  });

  t.after(async () => {
    await Promise.allSettled([
      academicPool?.end?.(),
      attendancePool?.end?.(),
      financePool?.end?.(),
    ]);
  });
});
