import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIntent, normalizeQueryText, resolvePersonFromDirectory } from '../services/intentDetector.js';

const MOCK_DIR = {
  students: [
    { student_id: 1, admission_number: 'ADM-2023-0001', student_name: 'Ananya Iyer' },
    { student_id: 2, admission_number: 'ADM-2023-0002', student_name: 'Ananya Sharma' },
    { student_id: 3, admission_number: 'ADM-2023-0003', student_name: 'Aarav Sharma' },
    { student_id: 4, admission_number: 'ADM-2023-0004', student_name: 'Vivaan Gupta' },
  ],
  teachers: [
    { teacher_id: 1, teacher_name: 'Dr. Kavita Rao' },
    { teacher_id: 2, teacher_name: 'Ms. Priya Kapoor' },
  ],
};

test('normalizeQueryText corrects common school-domain typos', () => {
  assert.match(normalizeQueryText('studnts with low attendence'), /students/i);
  assert.match(normalizeQueryText('studnts with low attendence'), /attendance/i);
  assert.match(normalizeQueryText('who faild the last exm'), /failed/i);
  assert.match(normalizeQueryText('toper in mathamatics'), /topper/i);
  assert.match(normalizeQueryText('toper in mathamatics'), /mathematics/i);
  assert.match(normalizeQueryText('techers salery due'), /teachers/i);
  assert.match(normalizeQueryText('techers salery due'), /salary/i);
});

test('detectIntent maps paraphrases and incomplete sentences accurately', () => {
  const topper = detectIntent('Who is topper in 10th?', [], MOCK_DIR);
  assert.equal(topper.intent, 'top_students');
  assert.equal(topper.entities.gradeNumber, '10');

  const irregular = detectIntent('Show me students who are not coming regularly.', [], MOCK_DIR);
  assert.equal(irregular.intent, 'low_attendance');

  const failed = detectIntent('How many students failed last exam?', [], MOCK_DIR);
  assert.equal(failed.intent, 'exam_failures');
  assert.equal(failed.isCount, true);

  const mathTeacher = detectIntent('Which teacher handles mathematics?', [], MOCK_DIR);
  assert.equal(mathTeacher.intent, 'teacher_lookup');
  assert.equal(mathTeacher.entities.subject, 'Mathematics');

  const highestMath = detectIntent('Who scored highest in Mathematics?', [], MOCK_DIR);
  assert.equal(highestMath.intent, 'top_students');
  assert.equal(highestMath.entities.subject, 'Mathematics');

  const below75 = detectIntent('Show students below 75% attendance.', [], MOCK_DIR);
  assert.equal(below75.intent, 'attendance_summary');
  assert.equal(below75.entities.threshold.op, '<');
  assert.equal(below75.entities.threshold.value, 75);

  const multiRisk = detectIntent('Show students with both poor attendance and low marks.', [], MOCK_DIR);
  assert.equal(multiRisk.intent, 'at_risk_students');

  const pendingSal = detectIntent('Which teachers have pending salaries?', [], MOCK_DIR);
  assert.equal(pendingSal.intent, 'faculty_salary');
  assert.equal(pendingSal.entities.onlyDue, true);
});

test('detectIntent handles nonexistent and ambiguous people safely', () => {
  const missing = detectIntent('Tell me about Ravi.', [], MOCK_DIR);
  assert.equal(missing.intent, 'person_not_found');

  const ambiguous = detectIntent('Tell me about Ananya', [], MOCK_DIR);
  assert.equal(ambiguous.intent, 'clarification_needed');
  assert.match(ambiguous.clarificationQuestion, /2 students/i);

  const barePronoun = detectIntent('What about his attendance?', [], MOCK_DIR);
  assert.equal(barePronoun.intent, 'clarification_needed');
});

test('detectIntent uses isolated sessionContext for ordinal and pronoun follow-ups', () => {
  const sessionCtx = {
    lastGradeNumber: '10',
    lastSubject: null,
    lastDate: '2026-12-25',
    lastEntity: { type: 'student', record: MOCK_DIR.students[2] },
  };

  const second = detectIntent('Who is second in that class?', [], MOCK_DIR, sessionCtx);
  assert.equal(second.intent, 'ordinal_rank');
  assert.equal(second.entities.gradeNumber, '10');
  assert.equal(second.entities.rankOffset, 1);

  const followAtt = detectIntent('What about his attendance?', [], MOCK_DIR, sessionCtx);
  assert.equal(followAtt.intent, 'student_attendance');
  assert.equal(followAtt.entities.student.student_name, 'Aarav Sharma');

  const thatDay = detectIntent('Was everyone present that day?', [], MOCK_DIR, sessionCtx);
  assert.equal(thatDay.intent, 'daily_attendance_check');
  assert.equal(thatDay.entities.date, '2026-12-25');
});

test('detectIntent prevents stale pronoun carry-over after not-found lookup', () => {
  const sessionCtx = { lastEntity: null, lastNotFoundName: 'Ravi' };
  const history = [
    { role: 'assistant', content: 'Aarav Sharma is ranked first.' },
    { role: 'user', content: 'Tell me about Ravi.' },
  ];
  const res = detectIntent('What about his attendance?', history, MOCK_DIR, sessionCtx);
  assert.equal(res.intent, 'person_not_found');
  assert.match(res.notFoundMessage, /Ravi/i);
});

test('detectIntent detects exam comparison, student comparison, timetable, and monthly fee collection', () => {
  assert.equal(detectIntent('Compare the last two examinations.', [], MOCK_DIR).intent, 'exam_comparison');
  assert.equal(detectIntent('Show timetable for Grade 10', [], MOCK_DIR).intent, 'timetable_lookup');
  assert.equal(detectIntent('How much fee was collected this month?', [], MOCK_DIR).intent, 'monthly_fee_collection');

  const cmp = detectIntent('Compare Aarav Sharma and Ananya Iyer', [], MOCK_DIR);
  assert.equal(cmp.intent, 'student_compare');
  assert.equal(cmp.entities.studentA.student_name, 'Aarav Sharma');
  assert.equal(cmp.entities.studentB.student_name, 'Ananya Iyer');
});

test('resolvePersonFromDirectory resolves admission numbers directly', () => {
  const match = resolvePersonFromDirectory('Show marks for ADM-2023-0003', MOCK_DIR.students, MOCK_DIR.teachers);
  assert.equal(match.status, 'unique');
  assert.equal(match.record.student_name, 'Aarav Sharma');

  const missing = resolvePersonFromDirectory('Show marks for ADM-2099-9999', MOCK_DIR.students, MOCK_DIR.teachers);
  assert.equal(missing.status, 'not_found');
  assert.equal(missing.isAdmissionNumber, true);
});

test('detectIntent resolves plural "their names" with same-sentence subject ("students presented on last friday")', () => {
  const presentRes = detectIntent('i want how many students presented on last friday along with their names', [], MOCK_DIR);
  assert.equal(presentRes.intent, 'present_students');
  assert.equal(presentRes.entities.wantNames, true);
  assert.ok(presentRes.entities.date);

  const absentRes = detectIntent('how many students were absent on last friday along with their names', [], MOCK_DIR);
  assert.equal(absentRes.intent, 'absent_students');
  assert.ok(absentRes.entities.date);

  const salRes = detectIntent('show teachers with their salaries', [], MOCK_DIR);
  assert.equal(salRes.intent, 'faculty_salary');
});

test('detectIntent captures least/lowest/highest attendance extremes with grade filter', () => {
  const least = detectIntent('which student having the least attendance in 10th grade', [], MOCK_DIR);
  assert.equal(least.intent, 'attendance_summary');
  assert.equal(least.entities.gradeNumber, '10');
  assert.equal(least.entities.direction, 'asc');

  const highest = detectIntent('who has the highest attendance in grade 9', [], MOCK_DIR);
  assert.equal(highest.intent, 'attendance_summary');
  assert.equal(highest.entities.gradeNumber, '9');
  assert.equal(highest.entities.direction, 'desc');
  assert.equal(highest.entities.groupBy, 'student');

  const dayLeast = detectIntent('which day has the least attendance', [], MOCK_DIR);
  assert.equal(dayLeast.intent, 'attendance_summary');
  assert.equal(dayLeast.entities.direction, 'asc');
  assert.equal(dayLeast.entities.groupBy, 'day');

  const monthLeast = detectIntent('which month had the lowest attendance in 10th grade', [], MOCK_DIR);
  assert.equal(monthLeast.entities.groupBy, 'month');
  assert.equal(monthLeast.entities.gradeNumber, '10');

  const classBest = detectIntent('which class has the best attendance', [], MOCK_DIR);
  assert.equal(classBest.entities.groupBy, 'class');
  assert.equal(classBest.entities.direction, 'desc');
});
