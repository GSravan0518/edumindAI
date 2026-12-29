import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateComprehensiveReportData,
  formatValidatedComprehensiveReport,
} from '../services/reportValidationService.js';

function makeValidPayload() {
  return {
    academicYear: '2026-2027',
    attendance: {
      hasAcademicYearColumn: false,
      totalRecords: 1000,
      presentCount: 830,
      absentCount: 120,
      lateCount: 30,
      excusedCount: 20,
      otherCount: 0,
      overallAttendancePct: 83,
      schoolDays: 20,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-28',
      holidayCount: 2,
      topAbsentSections: [
        { class_name: 'Grade 10', section_name: 'A', absent_count: 35, attendance_pct: 79, total_records: 200 },
      ],
    },
    finance: {
      totalBilled: 10000,
      totalPaid: 7500,
      totalOutstanding: 2500,
      transactionTotal: 7500,
      statusBreakdown: [
        { payment_status: 'Paid', record_count: 5, balance_due: 0 },
        { payment_status: 'Partial', record_count: 2, balance_due: 1000 },
        { payment_status: 'Pending', record_count: 1, balance_due: 1500 },
      ],
      misclassifiedPending: [],
      investigatedEight: [{ fee_id: 31, total_fee: 1000, paid_amount: 600, payment_status: 'Partial' }],
    },
    academic: {
      totalStudents: 100,
      validMarksCount: 495,
      excludedInvalidMarksCount: 5,
      gradeAverages: [{ class_name: 'Grade 10', students: 50, average_pct: 74.5 }],
      subjectAverages: [{ subject_name: 'Mathematics', entries: 100, average_pct: 76.2 }],
      exams: [
        { exam_name: 'Midterm', exam_date: '2026-10-15', participants: 98, participation_pct: 98 },
        { exam_name: 'Final', exam_date: '2026-12-15', participants: 100, participation_pct: 100 },
      ],
    },
    faculty: {
      uniqueFacultyCount: 2,
      totalAssignmentCount: 4,
      duplicateAssignmentsCount: 0,
      orphanAssignmentsCount: 0,
      multiGradeCount: 1,
      missingSubjectMappings: [],
      totalAllottedSessions: 200,
      totalTakenSessions: 190,
      completionPct: 95,
      members: [
        { teacher_id: 1, teacher_name: 'Dr. Meera Nair', subjects: 'Mathematics', classes_taught: 'Grade 9, Grade 10', grade_count: 2 },
        { teacher_id: 2, teacher_name: 'Mr. Ethan Wright', subjects: 'Physics', classes_taught: 'Grade 10', grade_count: 1 },
      ],
    },
    crossDomain: [{ class_name: 'Grade 10', students: 50, attendance_pct: 83, average_pct: 74.5 }],
  };
}

describe('Enterprise Report Validation & Reconciliation Engine (Sections A–G)', () => {
  it('passes valid reconciled data and formats all required output sections', () => {
    const payload = makeValidPayload();
    const validation = validateComprehensiveReportData(payload);
    assert.equal(validation.passed, true);
    assert.equal(validation.failures.length, 0);
    assert.ok(validation.warnings.some((w) => /Excluded 5 invalid/i.test(w)));
    assert.ok(validation.warnings.some((w) => /Multiple examinations/i.test(w)));

    const text = formatValidatedComprehensiveReport(payload, validation);
    assert.match(text, /### Verified Results/);
    assert.match(text, /### Unavailable Information/);
    assert.match(text, /### Reconciliation Warnings/);
    assert.match(text, /### Calculation Methodology/);
    assert.match(text, /### Five Evidence-Based Recommendations/);
  });

  it('blocks report when attendance category sum does not equal total records', () => {
    const payload = makeValidPayload();
    payload.attendance.absentCount = 99;
    const validation = validateComprehensiveReportData(payload);
    assert.equal(validation.passed, false);
    assert.ok(validation.failures.some((f) => f.domain === 'attendance' && /category sum/i.test(f.failedValidation)));

    const text = formatValidatedComprehensiveReport(payload, validation);
    assert.match(text, /blocked by the Report Validation Engine/i);
    assert.match(text, /Failed Validation:/);
  });

  it('blocks report on financial identity mismatch, transaction drift, or misclassified Pending fee', () => {
    const payload = makeValidPayload();
    payload.finance.transactionTotal = 7000;
    payload.finance.misclassifiedPending = [{ fee_id: 31, paid_amount: 600, total_fee: 1000, payment_status: 'Pending' }];
    const validation = validateComprehensiveReportData(payload);
    assert.equal(validation.passed, false);
    assert.ok(validation.failures.some((f) => /Payment transactions vs student_fees/i.test(f.failedValidation)));
    assert.ok(validation.failures.some((f) => /fee_id.*31|fee IDs: 31/i.test(f.discrepancy)));
  });

  it('blocks report on orphan faculty assignments or faculty count mismatch', () => {
    const payload = makeValidPayload();
    payload.faculty.orphanAssignmentsCount = 2;
    payload.faculty.uniqueFacultyCount = 5;
    const validation = validateComprehensiveReportData(payload);
    assert.equal(validation.passed, false);
    assert.ok(validation.failures.some((f) => f.domain === 'faculty' && /referential integrity/i.test(f.failedValidation)));
    assert.ok(validation.failures.some((f) => f.domain === 'faculty' && /Unique faculty count/i.test(f.failedValidation)));
  });
});
