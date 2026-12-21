import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSql } from '../services/sqlValidator.js';

test('validateSql accepts valid SELECT and appends LIMIT 100', () => {
  const res = validateSql('academic', 'SELECT student_id, student_name FROM students');
  assert.equal(res.valid, true);
  assert.match(res.sql, /LIMIT 100$/);
});

test('validateSql preserves explicit LIMIT', () => {
  const res = validateSql('finance', 'SELECT fee_id, total_fee FROM student_fees LIMIT 10');
  assert.equal(res.valid, true);
  assert.equal(res.sql, 'SELECT fee_id, total_fee FROM student_fees LIMIT 10');
});

test('validateSql rejects DML/DDL statements', () => {
  for (const sql of [
    'DELETE FROM students WHERE student_id = 1',
    'DROP TABLE students',
    'UPDATE student_fees SET paid_amount = 0',
    'INSERT INTO classes (class_name, academic_year) VALUES (\'X\', \'2025\')',
  ]) {
    const res = validateSql('academic', sql);
    assert.equal(res.valid, false);
  }
});

test('validateSql rejects multi-statement queries and SQL comments', () => {
  assert.equal(validateSql('academic', 'SELECT * FROM students; DROP TABLE students').valid, false);
  assert.equal(validateSql('academic', 'SELECT * FROM students -- bypass').valid, false);
  assert.equal(validateSql('finance', 'SELECT * FROM student_fees /* comment */').valid, false);
});

test('validateSql rejects tables not belonging to target database', () => {
  const res = validateSql('finance', 'SELECT * FROM students');
  assert.equal(res.valid, false);
  assert.match(res.error, /does not exist/i);
});
