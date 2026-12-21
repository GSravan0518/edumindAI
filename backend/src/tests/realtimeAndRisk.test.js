import test from 'node:test';
import assert from 'node:assert/strict';
import { publishEvent, getRecentEvents } from '../services/realtimeService.js';
import { computeStudentRiskProfiles } from '../services/riskAlertService.js';

test('publishEvent broadcasts and stores recent events in ring buffer', () => {
  const ev = publishEvent({
    type: 'payment:recorded',
    title: 'Fee Payment Received',
    message: '$500 received via UPI',
    severity: 'success',
    category: 'finance',
    actor: { name: 'Accountant', role: 'accountant' },
    data: { fee_id: 1, amount_paid: 500 },
  });

  assert.ok(ev.id);
  assert.ok(ev.timestamp);
  assert.equal(ev.type, 'payment:recorded');

  const recent = getRecentEvents(5);
  assert.ok(recent.some((item) => item.id === ev.id));
});

test('computeStudentRiskProfiles scores Critical, High, and Low risk students accurately', () => {
  const students = [
    { student_id: 1, student_name: 'Aarav Sharma', admission_number: 'ADM-001', class_name: 'Grade 10', section_name: 'A' },
    { student_id: 2, student_name: 'Priya Nair', admission_number: 'ADM-002', class_name: 'Grade 10', section_name: 'A' },
    { student_id: 3, student_name: 'Rohan Verma', admission_number: 'ADM-003', class_name: 'Grade 10', section_name: 'B' },
  ];

  const marks = [
    { student_id: 1, marks_obtained: 32, subject_name: 'Mathematics' },
    { student_id: 2, marks_obtained: 92, subject_name: 'Mathematics' },
    { student_id: 3, marks_obtained: 55, subject_name: 'Mathematics' },
  ];

  const fees = [
    { student_id: 1, total_fee: 1000, paid_amount: 400, balance_due: 600, payment_status: 'Overdue' },
    { student_id: 2, total_fee: 1000, paid_amount: 1000, balance_due: 0, payment_status: 'Paid' },
    { student_id: 3, total_fee: 1000, paid_amount: 500, balance_due: 500, payment_status: 'Pending' },
  ];

  const attendance = [
    { student_id: 1, attendance_percentage: 68 },
    { student_id: 2, attendance_percentage: 96 },
    { student_id: 3, attendance_percentage: 82 },
  ];

  const { summary, alerts } = computeStudentRiskProfiles(students, marks, fees, attendance);

  assert.equal(summary.totalEvaluated, 3);
  assert.equal(summary.critical, 1);
  assert.equal(summary.high, 1);
  assert.equal(summary.low, 1);

  assert.equal(alerts[0].student_id, 1);
  assert.equal(alerts[0].risk_level, 'Critical');
  assert.equal(alerts[0].risk_score, 100);

  assert.equal(alerts[1].student_id, 3);
  assert.equal(alerts[1].risk_level, 'High');
  assert.equal(alerts[1].risk_score, 60);

  assert.equal(alerts[2].student_id, 2);
  assert.equal(alerts[2].risk_level, 'Low');
  assert.equal(alerts[2].risk_score, 0);
});
