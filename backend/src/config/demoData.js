/**
 * In-memory demo dataset and query handler used automatically in production
 * when external database URLs (ACADEMIC_DB_URL / FINANCE_DB_URL / ATTENDANCE_DB_URL)
 * are not configured.
 */

const classes = [
  { class_id: 1, class_name: 'Grade 8' },
  { class_id: 2, class_name: 'Grade 9' },
  { class_id: 3, class_name: 'Grade 10' },
  { class_id: 4, class_name: 'Grade 11' },
  { class_id: 5, class_name: 'Grade 12' },
];

const sections = [
  { section_id: 1, section_name: 'A' },
  { section_id: 2, section_name: 'B' },
];

const subjects = [
  { subject_id: 1, subject_name: 'Mathematics' },
  { subject_id: 2, subject_name: 'Science' },
  { subject_id: 3, subject_name: 'English' },
  { subject_id: 4, subject_name: 'Computer Science' },
  { subject_id: 5, subject_name: 'History' },
];

const exams = [
  { exam_id: 1, exam_name: 'Mid-Term Exam', academic_year: '2026-27' },
  { exam_id: 2, exam_name: 'Final Exam', academic_year: '2026-27' },
];

const teachers = [
  { teacher_id: 1, teacher_name: 'Dr. Meera Nair', qualification: 'Ph.D. Mathematics', email: 'meera.nair@edumind.edu', contact_number: '+91-9810011001' },
  { teacher_id: 2, teacher_name: 'Prof. Arjun Menon', qualification: 'M.Sc. Physics', email: 'arjun.menon@edumind.edu', contact_number: '+91-9810011002' },
  { teacher_id: 3, teacher_name: 'Ms. Priya Kapoor', qualification: 'M.A. English', email: 'priya.kapoor@edumind.edu', contact_number: '+91-9810011003' },
  { teacher_id: 4, teacher_name: 'Mr. Vikram Joshi', qualification: 'M.Tech. CS', email: 'vikram.joshi@edumind.edu', contact_number: '+91-9810011004' },
  { teacher_id: 5, teacher_name: 'Dr. Sunita Rao', qualification: 'Ph.D. History', email: 'sunita.rao@edumind.edu', contact_number: '+91-9810011005' },
  { teacher_id: 6, teacher_name: 'Mr. Karthik Bhat', qualification: 'M.Sc. Chemistry', email: 'karthik.bhat@edumind.edu', contact_number: '+91-9810011006' },
  { teacher_id: 7, teacher_name: 'Ms. Neha Sharma', qualification: 'M.Sc. Mathematics', email: 'neha.sharma@edumind.edu', contact_number: '+91-9810011007' },
  { teacher_id: 8, teacher_name: 'Mr. Rahul Deshmukh', qualification: 'M.C.A.', email: 'rahul.d@edumind.edu', contact_number: '+91-9810011008' },
];

const teacherSubjects = [
  { teacher_id: 1, subject_id: 1, class_id: 3 },
  { teacher_id: 1, subject_id: 1, class_id: 5 },
  { teacher_id: 2, subject_id: 2, class_id: 3 },
  { teacher_id: 2, subject_id: 2, class_id: 4 },
  { teacher_id: 3, subject_id: 3, class_id: 2 },
  { teacher_id: 3, subject_id: 3, class_id: 3 },
  { teacher_id: 4, subject_id: 4, class_id: 4 },
  { teacher_id: 4, subject_id: 4, class_id: 5 },
  { teacher_id: 5, subject_id: 5, class_id: 1 },
  { teacher_id: 5, subject_id: 5, class_id: 2 },
  { teacher_id: 6, subject_id: 2, class_id: 1 },
  { teacher_id: 6, subject_id: 2, class_id: 2 },
  { teacher_id: 7, subject_id: 1, class_id: 1 },
  { teacher_id: 7, subject_id: 1, class_id: 2 },
  { teacher_id: 8, subject_id: 4, class_id: 3 },
];

const students = [
  { student_id: 1, admission_number: 'ADM-2026-001', student_name: 'Ananya Iyer', gender: 'Female', date_of_birth: '2011-03-14', class_id: 3, section_id: 1, parent_name: 'Ramesh Iyer', contact_number: '+91-9820010001', email: 'ananya.iyer@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 2, admission_number: 'ADM-2026-002', student_name: 'Vivaan Gupta', gender: 'Male', date_of_birth: '2011-07-22', class_id: 3, section_id: 1, parent_name: 'Sanjay Gupta', contact_number: '+91-9820010002', email: 'vivaan.gupta@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 3, admission_number: 'ADM-2026-003', student_name: 'Aarav Sharma', gender: 'Male', date_of_birth: '2011-11-05', class_id: 3, section_id: 2, parent_name: 'Rajesh Sharma', contact_number: '+91-9820010003', email: 'aarav.sharma@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 4, admission_number: 'ADM-2026-004', student_name: 'Diya Krishnan', gender: 'Female', date_of_birth: '2012-01-19', class_id: 2, section_id: 1, parent_name: 'Suresh Krishnan', contact_number: '+91-9820010004', email: 'diya.krishnan@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 5, admission_number: 'ADM-2026-005', student_name: 'Ishaan Verma', gender: 'Male', date_of_birth: '2012-05-30', class_id: 2, section_id: 2, parent_name: 'Deepak Verma', contact_number: '+91-9820010005', email: 'ishaan.verma@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 6, admission_number: 'ADM-2026-006', student_name: 'Saanvi Deshmukh', gender: 'Female', date_of_birth: '2010-08-11', class_id: 4, section_id: 1, parent_name: 'Prakash Deshmukh', contact_number: '+91-9820010006', email: 'saanvi.d@edumind.edu', admission_date: '2023-04-01' },
  { student_id: 7, admission_number: 'ADM-2026-007', student_name: 'Rohan Verma', gender: 'Male', date_of_birth: '2011-09-17', class_id: 3, section_id: 1, parent_name: 'Anil Verma', contact_number: '+91-9820010007', email: 'rohan.verma@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 8, admission_number: 'ADM-2026-008', student_name: 'Myra Singh', gender: 'Female', date_of_birth: '2013-02-24', class_id: 1, section_id: 1, parent_name: 'Harpreet Singh', contact_number: '+91-9820010008', email: 'myra.singh@edumind.edu', admission_date: '2025-04-01' },
  { student_id: 9, admission_number: 'ADM-2026-009', student_name: 'Aditya Rao', gender: 'Male', date_of_birth: '2010-12-09', class_id: 4, section_id: 2, parent_name: 'Venkat Rao', contact_number: '+91-9820010009', email: 'aditya.rao@edumind.edu', admission_date: '2023-04-01' },
  { student_id: 10, admission_number: 'ADM-2026-010', student_name: 'Kavya Nair', gender: 'Female', date_of_birth: '2009-06-15', class_id: 5, section_id: 1, parent_name: 'Gopal Nair', contact_number: '+91-9820010010', email: 'kavya.nair@edumind.edu', admission_date: '2022-04-01' },
  { student_id: 11, admission_number: 'ADM-2026-011', student_name: 'Arnav Kulkarni', gender: 'Male', date_of_birth: '2009-10-03', class_id: 5, section_id: 2, parent_name: 'Milind Kulkarni', contact_number: '+91-9820010011', email: 'arnav.k@edumind.edu', admission_date: '2022-04-01' },
  { student_id: 12, admission_number: 'ADM-2026-012', student_name: 'Kabir Patel', gender: 'Male', date_of_birth: '2011-04-27', class_id: 3, section_id: 2, parent_name: 'Nitin Patel', contact_number: '+91-9820010012', email: 'kabir.patel@edumind.edu', admission_date: '2024-04-01' },
  { student_id: 13, admission_number: 'ADM-2026-013', student_name: 'Meera Menon', gender: 'Female', date_of_birth: '2013-04-12', class_id: 1, section_id: 2, parent_name: 'Suresh Menon', contact_number: '+91-9820010013', email: 'meera.menon@edumind.edu', admission_date: '2025-04-01' },
  { student_id: 14, admission_number: 'ADM-2026-014', student_name: 'Devansh Joshi', gender: 'Male', date_of_birth: '2013-09-08', class_id: 1, section_id: 1, parent_name: 'Amit Joshi', contact_number: '+91-9820010014', email: 'devansh.j@edumind.edu', admission_date: '2025-04-01' },
  { student_id: 15, admission_number: 'ADM-2026-015', student_name: 'Riya Malhotra', gender: 'Female', date_of_birth: '2012-03-21', class_id: 2, section_id: 1, parent_name: 'Rohit Malhotra', contact_number: '+91-9820010015', email: 'riya.m@edumind.edu', admission_date: '2024-06-15' },
  { student_id: 16, admission_number: 'ADM-2026-016', student_name: 'Siddharth Bose', gender: 'Male', date_of_birth: '2012-11-14', class_id: 2, section_id: 2, parent_name: 'Subhash Bose', contact_number: '+91-9820010016', email: 'siddharth.b@edumind.edu', admission_date: '2025-01-10' },
  { student_id: 17, admission_number: 'ADM-2026-017', student_name: 'Tara Chatterjee', gender: 'Female', date_of_birth: '2010-05-02', class_id: 4, section_id: 1, parent_name: 'Anirban Chatterjee', contact_number: '+91-9820010017', email: 'tara.c@edumind.edu', admission_date: '2023-04-01' },
  { student_id: 18, admission_number: 'ADM-2026-018', student_name: 'Karan Mehta', gender: 'Male', date_of_birth: '2010-07-19', class_id: 4, section_id: 2, parent_name: 'Vikram Mehta', contact_number: '+91-9820010018', email: 'karan.mehta@edumind.edu', admission_date: '2026-01-05' },
  { student_id: 19, admission_number: 'ADM-2026-019', student_name: 'Nisha Reddy', gender: 'Female', date_of_birth: '2009-08-25', class_id: 5, section_id: 1, parent_name: 'Prasad Reddy', contact_number: '+91-9820010019', email: 'nisha.reddy@edumind.edu', admission_date: '2022-04-01' },
  { student_id: 20, admission_number: 'ADM-2026-020', student_name: 'Pranav Hegde', gender: 'Male', date_of_birth: '2009-12-11', class_id: 5, section_id: 2, parent_name: 'Ganesh Hegde', contact_number: '+91-9820010020', email: 'pranav.h@edumind.edu', admission_date: '2026-04-01' },
];

const marks = [
  { mark_id: 1, student_id: 1, exam_id: 1, subject_id: 1, marks_obtained: 92, maximum_marks: 100 },
  { mark_id: 2, student_id: 1, exam_id: 1, subject_id: 2, marks_obtained: 88, maximum_marks: 100 },
  { mark_id: 3, student_id: 1, exam_id: 1, subject_id: 3, marks_obtained: 91, maximum_marks: 100 },
  { mark_id: 4, student_id: 2, exam_id: 1, subject_id: 1, marks_obtained: 81, maximum_marks: 100 },
  { mark_id: 5, student_id: 2, exam_id: 1, subject_id: 2, marks_obtained: 76, maximum_marks: 100 },
  { mark_id: 6, student_id: 3, exam_id: 1, subject_id: 1, marks_obtained: 32, maximum_marks: 100 },
  { mark_id: 7, student_id: 3, exam_id: 1, subject_id: 2, marks_obtained: 45, maximum_marks: 100 },
  { mark_id: 8, student_id: 4, exam_id: 1, subject_id: 1, marks_obtained: 85, maximum_marks: 100 },
  { mark_id: 9, student_id: 4, exam_id: 1, subject_id: 3, marks_obtained: 89, maximum_marks: 100 },
  { mark_id: 10, student_id: 5, exam_id: 1, subject_id: 1, marks_obtained: 67, maximum_marks: 100 },
  { mark_id: 11, student_id: 6, exam_id: 1, subject_id: 4, marks_obtained: 94, maximum_marks: 100 },
  { mark_id: 12, student_id: 6, exam_id: 1, subject_id: 1, marks_obtained: 89, maximum_marks: 100 },
  { mark_id: 13, student_id: 7, exam_id: 1, subject_id: 1, marks_obtained: 28, maximum_marks: 100 },
  { mark_id: 14, student_id: 7, exam_id: 1, subject_id: 2, marks_obtained: 38, maximum_marks: 100 },
  { mark_id: 15, student_id: 8, exam_id: 1, subject_id: 5, marks_obtained: 83, maximum_marks: 100 },
  { mark_id: 16, student_id: 9, exam_id: 1, subject_id: 4, marks_obtained: 78, maximum_marks: 100 },
  { mark_id: 17, student_id: 10, exam_id: 1, subject_id: 1, marks_obtained: 95, maximum_marks: 100 },
  { mark_id: 18, student_id: 10, exam_id: 1, subject_id: 2, marks_obtained: 93, maximum_marks: 100 },
  { mark_id: 19, student_id: 11, exam_id: 1, subject_id: 1, marks_obtained: 72, maximum_marks: 100 },
  { mark_id: 20, student_id: 12, exam_id: 1, subject_id: 1, marks_obtained: 35, maximum_marks: 100 },
  { mark_id: 21, student_id: 12, exam_id: 1, subject_id: 3, marks_obtained: 54, maximum_marks: 100 },
  { mark_id: 22, student_id: 13, exam_id: 1, subject_id: 1, marks_obtained: 79, maximum_marks: 100 },
  { mark_id: 23, student_id: 13, exam_id: 1, subject_id: 5, marks_obtained: 88, maximum_marks: 100 },
  { mark_id: 24, student_id: 14, exam_id: 1, subject_id: 1, marks_obtained: 64, maximum_marks: 100 },
  { mark_id: 25, student_id: 14, exam_id: 1, subject_id: 2, marks_obtained: 71, maximum_marks: 100 },
  { mark_id: 26, student_id: 15, exam_id: 1, subject_id: 1, marks_obtained: 90, maximum_marks: 100 },
  { mark_id: 27, student_id: 15, exam_id: 1, subject_id: 3, marks_obtained: 94, maximum_marks: 100 },
  { mark_id: 28, student_id: 16, exam_id: 1, subject_id: 2, marks_obtained: 62, maximum_marks: 100 },
  { mark_id: 29, student_id: 16, exam_id: 1, subject_id: 5, marks_obtained: 70, maximum_marks: 100 },
  { mark_id: 30, student_id: 17, exam_id: 1, subject_id: 4, marks_obtained: 91, maximum_marks: 100 },
  { mark_id: 31, student_id: 17, exam_id: 1, subject_id: 2, marks_obtained: 86, maximum_marks: 100 },
  { mark_id: 32, student_id: 18, exam_id: 1, subject_id: 4, marks_obtained: 74, maximum_marks: 100 },
  { mark_id: 33, student_id: 18, exam_id: 1, subject_id: 1, marks_obtained: 69, maximum_marks: 100 },
  { mark_id: 34, student_id: 19, exam_id: 1, subject_id: 1, marks_obtained: 88, maximum_marks: 100 },
  { mark_id: 35, student_id: 19, exam_id: 1, subject_id: 4, marks_obtained: 92, maximum_marks: 100 },
  { mark_id: 36, student_id: 20, exam_id: 1, subject_id: 1, marks_obtained: 77, maximum_marks: 100 },
  { mark_id: 37, student_id: 20, exam_id: 1, subject_id: 2, marks_obtained: 82, maximum_marks: 100 },
];

const feeCategories = [
  { category_id: 1, category_name: 'Annual Tuition' },
  { category_id: 2, category_name: 'Lab & Technology' },
];

const feeStructures = [
  { fee_structure_id: 1, class_id: 1, category_id: 1, academic_year: '2026-27', amount: 4500 },
  { fee_structure_id: 2, class_id: 2, category_id: 1, academic_year: '2026-27', amount: 4800 },
  { fee_structure_id: 3, class_id: 3, category_id: 1, academic_year: '2026-27', amount: 5200 },
  { fee_structure_id: 4, class_id: 4, category_id: 2, academic_year: '2026-27', amount: 5600 },
  { fee_structure_id: 5, class_id: 5, category_id: 2, academic_year: '2026-27', amount: 6000 },
];

const studentFees = [
  { fee_id: 1, student_id: 1, fee_structure_id: 3, total_fee: 5200, paid_amount: 5200, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 2, student_id: 2, fee_structure_id: 3, total_fee: 5200, paid_amount: 5200, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 3, student_id: 3, fee_structure_id: 3, total_fee: 5200, paid_amount: 1500, due_date: '2026-06-30', payment_status: 'Overdue' },
  { fee_id: 4, student_id: 4, fee_structure_id: 2, total_fee: 4800, paid_amount: 4800, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 5, student_id: 5, fee_structure_id: 2, total_fee: 4800, paid_amount: 2400, due_date: '2026-07-15', payment_status: 'Partial' },
  { fee_id: 6, student_id: 6, fee_structure_id: 4, total_fee: 5600, paid_amount: 5600, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 7, student_id: 7, fee_structure_id: 3, total_fee: 5200, paid_amount: 0, due_date: '2026-06-15', payment_status: 'Pending' },
  { fee_id: 8, student_id: 8, fee_structure_id: 1, total_fee: 4500, paid_amount: 4500, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 9, student_id: 9, fee_structure_id: 4, total_fee: 5600, paid_amount: 3000, due_date: '2026-07-15', payment_status: 'Partial' },
  { fee_id: 10, student_id: 10, fee_structure_id: 5, total_fee: 6000, paid_amount: 6000, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 11, student_id: 11, fee_structure_id: 5, total_fee: 6000, paid_amount: 6000, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 12, student_id: 12, fee_structure_id: 3, total_fee: 5200, paid_amount: 1000, due_date: '2026-06-15', payment_status: 'Overdue' },
  { fee_id: 13, student_id: 13, fee_structure_id: 1, total_fee: 4500, paid_amount: 4500, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 14, student_id: 14, fee_structure_id: 1, total_fee: 4500, paid_amount: 2250, due_date: '2026-07-15', payment_status: 'Partial' },
  { fee_id: 15, student_id: 15, fee_structure_id: 2, total_fee: 4800, paid_amount: 4800, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 16, student_id: 16, fee_structure_id: 2, total_fee: 4800, paid_amount: 0, due_date: '2026-07-15', payment_status: 'Pending' },
  { fee_id: 17, student_id: 17, fee_structure_id: 4, total_fee: 5600, paid_amount: 5600, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 18, student_id: 18, fee_structure_id: 4, total_fee: 5600, paid_amount: 2800, due_date: '2026-07-15', payment_status: 'Partial' },
  { fee_id: 19, student_id: 19, fee_structure_id: 5, total_fee: 6000, paid_amount: 6000, due_date: '2026-06-30', payment_status: 'Paid' },
  { fee_id: 20, student_id: 20, fee_structure_id: 5, total_fee: 6000, paid_amount: 3000, due_date: '2026-07-15', payment_status: 'Partial' },
];

const payments = [
  { payment_id: 1, fee_id: 1, amount_paid: 5200, payment_method: 'Bank Transfer', payment_date: '2026-05-10', transaction_reference: 'TXN-900101' },
  { payment_id: 2, fee_id: 2, amount_paid: 5200, payment_method: 'Card', payment_date: '2026-05-12', transaction_reference: 'TXN-900102' },
  { payment_id: 3, fee_id: 3, amount_paid: 1500, payment_method: 'UPI', payment_date: '2026-05-15', transaction_reference: 'TXN-900103' },
  { payment_id: 4, fee_id: 5, amount_paid: 2400, payment_method: 'Card', payment_date: '2026-05-18', transaction_reference: 'TXN-900104' },
  { payment_id: 5, fee_id: 10, amount_paid: 6000, payment_method: 'Bank Transfer', payment_date: '2026-05-20', transaction_reference: 'TXN-900105' },
  { payment_id: 6, fee_id: 12, amount_paid: 1000, payment_method: 'Cash', payment_date: '2026-05-21', transaction_reference: 'TXN-900106' },
  { payment_id: 7, fee_id: 13, amount_paid: 4500, payment_method: 'UPI', payment_date: '2026-05-22', transaction_reference: 'TXN-900107' },
  { payment_id: 8, fee_id: 14, amount_paid: 2250, payment_method: 'Card', payment_date: '2026-05-23', transaction_reference: 'TXN-900108' },
  { payment_id: 9, fee_id: 15, amount_paid: 4800, payment_method: 'Bank Transfer', payment_date: '2026-05-24', transaction_reference: 'TXN-900109' },
  { payment_id: 10, fee_id: 17, amount_paid: 5600, payment_method: 'UPI', payment_date: '2026-05-25', transaction_reference: 'TXN-900110' },
  { payment_id: 11, fee_id: 18, amount_paid: 2800, payment_method: 'Card', payment_date: '2026-05-26', transaction_reference: 'TXN-900111' },
  { payment_id: 12, fee_id: 19, amount_paid: 6000, payment_method: 'Bank Transfer', payment_date: '2026-05-27', transaction_reference: 'TXN-900112' },
  { payment_id: 13, fee_id: 20, amount_paid: 3000, payment_method: 'UPI', payment_date: '2026-05-28', transaction_reference: 'TXN-900113' },
];

const discounts = [
  { discount_id: 1, discount_name: 'Merit Scholarship', discount_type: 'Percentage', discount_value: 25, criteria: 'Top 5% academic score' },
  { discount_id: 2, discount_name: 'Sibling Concession', discount_type: 'Fixed', discount_value: 500, criteria: 'Two or more siblings enrolled' },
  { discount_id: 3, discount_name: 'Sports Excellence', discount_type: 'Percentage', discount_value: 15, criteria: 'State or national level sports representation' },
  { discount_id: 4, discount_name: 'Staff Ward Benefit', discount_type: 'Percentage', discount_value: 50, criteria: 'Children of full-time school faculty' },
];

function offsetIsoDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const yesterdayDate = offsetIsoDate(-1);
const todayDate = offsetIsoDate(0);

const attendanceSessions = [
  { session_id: 1, class_id: 1, attendance_date: '2026-08-01', session_type: 'Full Day' },
  { session_id: 2, class_id: 2, attendance_date: '2026-08-01', session_type: 'Full Day' },
  { session_id: 3, class_id: 3, attendance_date: '2026-08-01', session_type: 'Full Day' },
  { session_id: 4, class_id: 4, attendance_date: '2026-08-01', session_type: 'Full Day' },
  { session_id: 5, class_id: 5, attendance_date: '2026-08-01', session_type: 'Full Day' },
  { session_id: 6, class_id: 3, attendance_date: '2026-08-02', session_type: 'Full Day' },
  { session_id: 7, class_id: 3, attendance_date: '2026-08-03', session_type: 'Full Day' },
  { session_id: 8, class_id: 3, attendance_date: '2026-08-04', session_type: 'Full Day' },
  // Dynamic yesterday & today sessions for all 5 grades (Grade 8 - Grade 12)
  { session_id: 9, class_id: 1, attendance_date: yesterdayDate, session_type: 'Full Day' },
  { session_id: 10, class_id: 2, attendance_date: yesterdayDate, session_type: 'Full Day' },
  { session_id: 11, class_id: 3, attendance_date: yesterdayDate, session_type: 'Full Day' },
  { session_id: 12, class_id: 4, attendance_date: yesterdayDate, session_type: 'Full Day' },
  { session_id: 13, class_id: 5, attendance_date: yesterdayDate, session_type: 'Full Day' },
  { session_id: 14, class_id: 1, attendance_date: todayDate, session_type: 'Full Day' },
  { session_id: 15, class_id: 2, attendance_date: todayDate, session_type: 'Full Day' },
  { session_id: 16, class_id: 3, attendance_date: todayDate, session_type: 'Full Day' },
  { session_id: 17, class_id: 4, attendance_date: todayDate, session_type: 'Full Day' },
  { session_id: 18, class_id: 5, attendance_date: todayDate, session_type: 'Full Day' },
];

const studentAttendance = [
  // Student 1 (100%)
  { attendance_id: 1, session_id: 3, student_id: 1, status: 'Present', remarks: null },
  { attendance_id: 2, session_id: 6, student_id: 1, status: 'Present', remarks: null },
  { attendance_id: 3, session_id: 7, student_id: 1, status: 'Present', remarks: null },
  { attendance_id: 4, session_id: 8, student_id: 1, status: 'Present', remarks: null },
  // Student 2 (100%)
  { attendance_id: 5, session_id: 3, student_id: 2, status: 'Present', remarks: null },
  { attendance_id: 6, session_id: 6, student_id: 2, status: 'Present', remarks: null },
  // Student 3 Aarav Sharma (50% < 75%)
  { attendance_id: 7, session_id: 3, student_id: 3, status: 'Present', remarks: null },
  { attendance_id: 8, session_id: 6, student_id: 3, status: 'Absent', remarks: 'Unexcused' },
  { attendance_id: 9, session_id: 7, student_id: 3, status: 'Absent', remarks: 'Sick' },
  { attendance_id: 10, session_id: 8, student_id: 3, status: 'Present', remarks: null },
  // Student 4 (100%)
  { attendance_id: 11, session_id: 2, student_id: 4, status: 'Present', remarks: null },
  // Student 5 (100%)
  { attendance_id: 12, session_id: 2, student_id: 5, status: 'Present', remarks: null },
  // Student 6 (100%)
  { attendance_id: 13, session_id: 4, student_id: 6, status: 'Present', remarks: null },
  // Student 7 Rohan Verma (50% < 75%)
  { attendance_id: 14, session_id: 3, student_id: 7, status: 'Absent', remarks: 'Family travel' },
  { attendance_id: 15, session_id: 6, student_id: 7, status: 'Present', remarks: null },
  { attendance_id: 16, session_id: 7, student_id: 7, status: 'Absent', remarks: null },
  { attendance_id: 17, session_id: 8, student_id: 7, status: 'Present', remarks: null },
  // Student 8 (100%)
  { attendance_id: 18, session_id: 1, student_id: 8, status: 'Present', remarks: null },
  // Student 9 (100%)
  { attendance_id: 19, session_id: 4, student_id: 9, status: 'Present', remarks: null },
  // Student 10 (100%)
  { attendance_id: 20, session_id: 5, student_id: 10, status: 'Present', remarks: null },
  // Student 11 (100%)
  { attendance_id: 21, session_id: 5, student_id: 11, status: 'Present', remarks: null },
  // Student 12 Kabir Patel (25% < 75%)
  { attendance_id: 22, session_id: 3, student_id: 12, status: 'Absent', remarks: null },
  { attendance_id: 23, session_id: 6, student_id: 12, status: 'Absent', remarks: null },
  { attendance_id: 24, session_id: 7, student_id: 12, status: 'Absent', remarks: null },
  { attendance_id: 25, session_id: 8, student_id: 12, status: 'Present', remarks: null },
  // Students 13-20
  { attendance_id: 26, session_id: 1, student_id: 13, status: 'Present', remarks: null },
  { attendance_id: 27, session_id: 1, student_id: 14, status: 'Absent', remarks: 'Dental appointment' },
  { attendance_id: 28, session_id: 2, student_id: 15, status: 'Present', remarks: null },
  { attendance_id: 29, session_id: 2, student_id: 16, status: 'Late', remarks: 'Traffic' },
  { attendance_id: 30, session_id: 4, student_id: 17, status: 'Present', remarks: null },
  { attendance_id: 31, session_id: 4, student_id: 18, status: 'Present', remarks: null },
  { attendance_id: 32, session_id: 5, student_id: 19, status: 'Present', remarks: null },
  { attendance_id: 33, session_id: 5, student_id: 20, status: 'Absent', remarks: null },
  // Yesterday attendance across all grades (sessions 9-13)
  { attendance_id: 34, session_id: 9, student_id: 8, status: 'Present', remarks: null },
  { attendance_id: 35, session_id: 9, student_id: 13, status: 'Present', remarks: null },
  { attendance_id: 36, session_id: 9, student_id: 14, status: 'Absent', remarks: 'Fever' },
  { attendance_id: 37, session_id: 10, student_id: 4, status: 'Present', remarks: null },
  { attendance_id: 38, session_id: 10, student_id: 5, status: 'Absent', remarks: 'Family event' },
  { attendance_id: 39, session_id: 10, student_id: 15, status: 'Present', remarks: null },
  { attendance_id: 40, session_id: 10, student_id: 16, status: 'Present', remarks: null },
  { attendance_id: 41, session_id: 11, student_id: 1, status: 'Present', remarks: null },
  { attendance_id: 42, session_id: 11, student_id: 2, status: 'Present', remarks: null },
  { attendance_id: 43, session_id: 11, student_id: 3, status: 'Absent', remarks: 'Sick' },
  { attendance_id: 44, session_id: 11, student_id: 7, status: 'Absent', remarks: 'Unexcused' },
  { attendance_id: 45, session_id: 11, student_id: 12, status: 'Absent', remarks: null },
  { attendance_id: 46, session_id: 12, student_id: 6, status: 'Present', remarks: null },
  { attendance_id: 47, session_id: 12, student_id: 9, status: 'Present', remarks: null },
  { attendance_id: 48, session_id: 12, student_id: 17, status: 'Present', remarks: null },
  { attendance_id: 49, session_id: 12, student_id: 18, status: 'Late', remarks: 'Bus delay' },
  { attendance_id: 50, session_id: 13, student_id: 10, status: 'Present', remarks: null },
  { attendance_id: 51, session_id: 13, student_id: 11, status: 'Present', remarks: null },
  { attendance_id: 52, session_id: 13, student_id: 19, status: 'Present', remarks: null },
  { attendance_id: 53, session_id: 13, student_id: 20, status: 'Absent', remarks: 'Medical leave' },
  // Today attendance across all grades (sessions 14-18)
  { attendance_id: 54, session_id: 14, student_id: 8, status: 'Present', remarks: null },
  { attendance_id: 55, session_id: 14, student_id: 13, status: 'Present', remarks: null },
  { attendance_id: 56, session_id: 14, student_id: 14, status: 'Present', remarks: null },
  { attendance_id: 57, session_id: 15, student_id: 4, status: 'Present', remarks: null },
  { attendance_id: 58, session_id: 15, student_id: 5, status: 'Present', remarks: null },
  { attendance_id: 59, session_id: 15, student_id: 15, status: 'Absent', remarks: 'Cold' },
  { attendance_id: 60, session_id: 15, student_id: 16, status: 'Present', remarks: null },
  { attendance_id: 61, session_id: 16, student_id: 1, status: 'Present', remarks: null },
  { attendance_id: 62, session_id: 16, student_id: 2, status: 'Present', remarks: null },
  { attendance_id: 63, session_id: 16, student_id: 3, status: 'Present', remarks: null },
  { attendance_id: 64, session_id: 16, student_id: 7, status: 'Absent', remarks: null },
  { attendance_id: 65, session_id: 16, student_id: 12, status: 'Absent', remarks: null },
  { attendance_id: 66, session_id: 17, student_id: 6, status: 'Present', remarks: null },
  { attendance_id: 67, session_id: 17, student_id: 9, status: 'Present', remarks: null },
  { attendance_id: 68, session_id: 17, student_id: 17, status: 'Present', remarks: null },
  { attendance_id: 69, session_id: 17, student_id: 18, status: 'Present', remarks: null },
  { attendance_id: 70, session_id: 18, student_id: 10, status: 'Present', remarks: null },
  { attendance_id: 71, session_id: 18, student_id: 11, status: 'Present', remarks: null },
  { attendance_id: 72, session_id: 18, student_id: 19, status: 'Present', remarks: null },
  { attendance_id: 73, session_id: 18, student_id: 20, status: 'Present', remarks: null },
];

const leaveRequests = [
  { leave_id: 1, applicant_type: 'Student', student_id: 3, teacher_id: null, start_date: '2026-08-10', end_date: '2026-08-12', reason: 'Viral fever', status: 'Pending', created_at: '2026-08-08T09:00:00Z' },
  { leave_id: 2, applicant_type: 'Teacher', student_id: null, teacher_id: 2, start_date: '2026-08-14', end_date: '2026-08-15', reason: 'Academic conference', status: 'Approved', created_at: '2026-08-07T11:30:00Z' },
  { leave_id: 3, applicant_type: 'Student', student_id: 7, teacher_id: null, start_date: '2026-08-18', end_date: '2026-08-19', reason: 'Family function', status: 'Pending', created_at: '2026-08-06T14:15:00Z' },
  { leave_id: 4, applicant_type: 'Student', student_id: 14, teacher_id: null, start_date: '2026-08-20', end_date: '2026-08-20', reason: 'Dental appointment', status: 'Approved', created_at: '2026-08-05T10:00:00Z' },
  { leave_id: 5, applicant_type: 'Teacher', student_id: null, teacher_id: 5, start_date: '2026-08-22', end_date: '2026-08-23', reason: 'Personal leave', status: 'Pending', created_at: '2026-08-04T16:45:00Z' },
];

const classMap = () => new Map(classes.map((c) => [c.class_id, c.class_name]));
const sectionMap = () => new Map(sections.map((s) => [s.section_id, s.section_name]));
const subjectMap = () => new Map(subjects.map((s) => [s.subject_id, s.subject_name]));
const examMap = () => new Map(exams.map((e) => [e.exam_id, e.exam_name]));

function computeAttendanceByStudent() {
  const byStudent = new Map();
  for (const row of studentAttendance) {
    if (!byStudent.has(row.student_id)) {
      byStudent.set(row.student_id, { total: 0, present: 0, absent: 0 });
    }
    const agg = byStudent.get(row.student_id);
    agg.total += 1;
    if (row.status === 'Present') agg.present += 1;
    if (row.status === 'Absent') agg.absent += 1;
  }
  return Array.from(byStudent.entries()).map(([student_id, agg]) => ({
    student_id,
    total_sessions: agg.total,
    present_sessions: agg.present,
    absent_sessions: agg.absent,
    attendance_percentage: agg.total ? Number(((agg.present / agg.total) * 100).toFixed(2)) : 0,
  }));
}

export function recordDemoPayment({ fee_id, amount_paid, payment_method, payment_date, transaction_reference }) {
  const fee = studentFees.find((f) => f.fee_id === Number(fee_id));
  if (!fee) return { notFound: true };

  const newPaid = Number(fee.paid_amount) + Number(amount_paid);
  const total = Number(fee.total_fee);
  const newStatus = newPaid >= total ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';

  payments.unshift({
    payment_id: payments.length + 1,
    fee_id: fee.fee_id,
    amount_paid: Number(amount_paid),
    payment_method,
    payment_date,
    transaction_reference,
  });

  fee.paid_amount = Math.min(newPaid, total);
  fee.payment_status = newStatus;

  return { fee, payment_status: newStatus };
}

function executeAcademicDemo(sql, params = []) {
  const s = sql.replace(/\s+/g, ' ').trim();

  if (s.startsWith('INSERT INTO students')) {
    const nextId = students.reduce((m, r) => Math.max(m, r.student_id), 0) + 1;
    const student = {
      student_id: nextId,
      admission_number: params[0],
      student_name: params[1],
      gender: params[2],
      date_of_birth: params[3],
      class_id: Number(params[4]),
      section_id: Number(params[5]),
      parent_name: params[6],
      contact_number: params[7],
      email: params[8],
      admission_date: params[9],
    };
    students.push(student);
    return [student];
  }

  if (s.startsWith('INSERT INTO marks')) {
    const [student_id, exam_id, subject_id, marks_obtained, maximum_marks] = params.map(Number);
    const existing = marks.find(
      (m) => m.student_id === student_id && m.exam_id === exam_id && m.subject_id === subject_id
    );
    if (existing) {
      existing.marks_obtained = marks_obtained;
      existing.maximum_marks = maximum_marks;
      return [existing];
    }
    const mark = {
      mark_id: marks.reduce((m, r) => Math.max(m, r.mark_id), 0) + 1,
      student_id,
      exam_id,
      subject_id,
      marks_obtained,
      maximum_marks,
    };
    marks.push(mark);
    return [mark];
  }

  if (/^SELECT\s+COUNT\(/i.test(s) && /\bFROM\s+(?:students|student_enrollments)\b/i.test(s)) {
    const classMatch = s.match(/class_name\s+ILIKE\s+'%([^%']+)%'/i);
    const classFilter = classMatch ? classMatch[1].toLowerCase() : null;
    const cMap = classMap();
    const filtered = students.filter((st) => !classFilter || (cMap.get(st.class_id) || '').toLowerCase().includes(classFilter));
    const aliasMatch = s.match(/AS\s+([a-z_]+)/i);
    const alias = aliasMatch ? aliasMatch[1] : 'total_students';
    return [{ [alias]: filtered.length, total_students: filtered.length }];
  }

  if (/\bFROM\s+academic_years\b/i.test(s)) {
    return [
      { academic_year_id: 1, year_name: '2024-2025', start_date: '2024-08-01', end_date: '2025-07-31', status: 'Completed' },
      { academic_year_id: 2, year_name: '2025-2026', start_date: '2025-08-01', end_date: '2026-07-31', status: 'Completed' },
      { academic_year_id: 3, year_name: '2026-2027', start_date: '2026-08-01', end_date: '2027-07-31', status: 'Active' },
      { academic_year_id: 4, year_name: '2027-2028', start_date: '2027-08-01', end_date: '2028-07-31', status: 'Upcoming' },
    ];
  }

  if (s.includes('AVG(m.marks_obtained)') && s.includes('GROUP BY sub.subject_name')) {
    const subMap = subjectMap();
    const bySub = new Map();
    for (const m of marks) {
      const name = subMap.get(m.subject_id) || `Subject #${m.subject_id}`;
      if (!bySub.has(name)) bySub.set(name, []);
      bySub.get(name).push(m.marks_obtained);
    }
    return Array.from(bySub.entries())
      .map(([subject_name, vals]) => ({
        subject_name,
        average_marks: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)),
      }))
      .sort((a, b) => b.average_marks - a.average_marks);
  }

  if (s.includes('AVG(m.marks_obtained)') && s.includes('GROUP BY s.student_id')) {
    const cMap = classMap();
    const byStu = new Map();
    for (const m of marks) {
      if (!byStu.has(m.student_id)) byStu.set(m.student_id, []);
      byStu.get(m.student_id).push(m.marks_obtained);
    }
    const classMatch = s.match(/class_name\s+ILIKE\s+'%([^%']+)%'/i);
    const classFilter = classMatch ? classMatch[1].toLowerCase() : null;
    const limitMatch = s.match(/LIMIT\s+(\d+)/i);
    const limit = limitMatch ? Number(limitMatch[1]) : 100;
    return students
      .filter((st) => byStu.has(st.student_id))
      .map((st) => {
        const vals = byStu.get(st.student_id);
        return {
          student_id: st.student_id,
          student_name: st.student_name,
          class_name: cMap.get(st.class_id) || '',
          average_marks: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)),
        };
      })
      .filter((r) => !classFilter || r.class_name.toLowerCase().includes(classFilter))
      .sort((a, b) => b.average_marks - a.average_marks)
      .slice(0, limit);
  }

  if (s.includes('FROM marks m') && s.includes("ILIKE '%Math%'")) {
    const thresholdMatch = s.match(/marks_obtained\s*<\s*(\d+)/i);
    const threshold = thresholdMatch ? Number(thresholdMatch[1]) : 40;
    const cMap = classMap();
    const secMap = sectionMap();
    const subMap = subjectMap();
    return marks
      .filter((m) => subMap.get(m.subject_id) === 'Mathematics' && m.marks_obtained < threshold)
      .map((m) => {
        const st = students.find((x) => x.student_id === m.student_id);
        return {
          student_id: st.student_id,
          admission_number: st.admission_number,
          student_name: st.student_name,
          class_name: cMap.get(st.class_id) || '',
          section_name: secMap.get(st.section_id) || '',
          subject_name: 'Mathematics',
          marks_obtained: m.marks_obtained,
          maximum_marks: m.maximum_marks,
        };
      });
  }

  if (s.includes('FROM marks m')) {
    const cMap = classMap();
    const eMap = examMap();
    const subMap = subjectMap();
    const nameMatch = s.match(/student_name\s+ILIKE\s+'%([^%']+)%'/i);
    const nameFilter = nameMatch ? nameMatch[1].toLowerCase() : null;
    return marks
      .map((m) => {
        const st = students.find((x) => x.student_id === m.student_id) || {};
        return {
          mark_id: m.mark_id,
          student_id: m.student_id,
          student_name: st.student_name || '',
          admission_number: st.admission_number || '',
          class_name: cMap.get(st.class_id) || '',
          exam_id: m.exam_id,
          exam_name: eMap.get(m.exam_id) || '',
          subject_id: m.subject_id,
          subject_name: subMap.get(m.subject_id) || '',
          marks_obtained: m.marks_obtained,
          maximum_marks: m.maximum_marks,
        };
      })
      .filter((r) => !nameFilter || r.student_name.toLowerCase().includes(nameFilter))
      .sort((a, b) => a.student_id - b.student_id || a.subject_id - b.subject_id);
  }

  if (s.includes('FROM teachers t') && s.includes('STRING_AGG')) {
    const subMap = subjectMap();
    return teachers.map((t) => ({
      ...t,
      subjects: teacherSubjects
        .filter((ts) => ts.teacher_id === t.teacher_id)
        .map((ts) => subMap.get(ts.subject_id))
        .filter(Boolean)
        .join(', '),
    }));
  }

  if (s.includes('FROM teachers t')) {
    const subMap = subjectMap();
    const cMap = classMap();
    return teachers.flatMap((t) => {
      const assigned = teacherSubjects.filter((ts) => ts.teacher_id === t.teacher_id);
      if (!assigned.length) return [{ ...t, subject_name: null, class_name: null }];
      return assigned.map((ts) => ({
        teacher_id: t.teacher_id,
        teacher_name: t.teacher_name,
        qualification: t.qualification,
        subject_name: subMap.get(ts.subject_id) || '',
        class_name: cMap.get(ts.class_id) || '',
      }));
    });
  }

  if (s.includes('FROM teachers')) return teachers;
  if (s.includes('FROM classes')) return classes;
  if (s.includes('FROM sections')) return sections;
  if (s.includes('FROM subjects')) return subjects;
  if (s.includes('FROM exams')) return exams;

  // Default: students query (with optional class/section joins and optional filters)
  const cMap = classMap();
  const secMap = sectionMap();
  const nameMatch = s.match(/student_name\s+ILIKE\s+'%([^%']+)%'/i);
  const nameFilter = nameMatch ? nameMatch[1].toLowerCase() : null;
  const admDateMatch = s.match(/admission_date\s*=\s*'(\d{4}-\d{2}-\d{2})'/i);
  const admDateFilter = admDateMatch ? admDateMatch[1] : null;
  const classMatch = s.match(/class_name\s+ILIKE\s+'%([^%']+)%'/i);
  const classFilter = classMatch ? classMatch[1].toLowerCase() : null;
  const genderMatch = s.match(/gender\s*=\s*'([^']+)'/i);
  const genderFilter = genderMatch ? genderMatch[1].toLowerCase() : null;

  return students
    .map((st) => ({
      ...st,
      class_name: cMap.get(st.class_id) || '',
      section_name: secMap.get(st.section_id) || '',
    }))
    .filter((st) => !nameFilter || st.student_name.toLowerCase().includes(nameFilter))
    .filter((st) => !admDateFilter || st.admission_date === admDateFilter)
    .filter((st) => !classFilter || st.class_name.toLowerCase().includes(classFilter))
    .filter((st) => !genderFilter || st.gender.toLowerCase() === genderFilter);
}

function executeFinanceDemo(sql) {
  const s = sql.replace(/\s+/g, ' ').trim();

  if (s.includes('SUM(total_fee)') && s.includes('SUM(paid_amount)') && !s.includes('GROUP BY')) {
    const total_billed = studentFees.reduce((sum, f) => sum + f.total_fee, 0);
    const total_collected = studentFees.reduce((sum, f) => sum + f.paid_amount, 0);
    return [{ total_billed, total_collected, total_pending: total_billed - total_collected }];
  }

  if (s.includes('GROUP BY payment_status')) {
    const byStatus = new Map();
    for (const f of studentFees) {
      if (!byStatus.has(f.payment_status)) {
        byStatus.set(f.payment_status, { status: f.payment_status, count: 0, pending_amount: 0 });
      }
      const entry = byStatus.get(f.payment_status);
      entry.count += 1;
      entry.pending_amount += f.total_fee - f.paid_amount;
    }
    return Array.from(byStatus.values());
  }

  if (s.includes('GROUP BY fs.class_id')) {
    const fsMap = new Map(feeStructures.map((fs) => [fs.fee_structure_id, fs]));
    const byClass = new Map();
    for (const f of studentFees) {
      const fs = fsMap.get(f.fee_structure_id);
      if (!fs) continue;
      if (!byClass.has(fs.class_id)) {
        byClass.set(fs.class_id, { class_id: fs.class_id, collected_amount: 0, pending_amount: 0, total_billed: 0 });
      }
      const entry = byClass.get(fs.class_id);
      entry.collected_amount += f.paid_amount;
      entry.pending_amount += f.total_fee - f.paid_amount;
      entry.total_billed += f.total_fee;
    }
    return Array.from(byClass.values()).sort((a, b) => a.class_id - b.class_id);
  }

  if (s.includes('FROM payments')) {
    const feeMap = new Map(studentFees.map((f) => [f.fee_id, f]));
    return payments.map((p) => ({
      ...p,
      student_id: feeMap.get(p.fee_id)?.student_id || null,
    }));
  }

  if (s.includes('FROM discounts')) {
    return discounts;
  }

  // student_fees queries
  const fsMap = new Map(feeStructures.map((fs) => [fs.fee_structure_id, fs]));
  const catMap = new Map(feeCategories.map((c) => [c.category_id, c.category_name]));
  const onlyPending = s.includes("('Pending', 'Partial', 'Overdue')");
  return studentFees
    .filter((f) => !onlyPending || ['Pending', 'Partial', 'Overdue'].includes(f.payment_status))
    .map((f) => {
      const fs = fsMap.get(f.fee_structure_id) || {};
      return {
        ...f,
        balance_due: f.total_fee - f.paid_amount,
        category_name: catMap.get(fs.category_id) || 'Annual Tuition',
        academic_year: fs.academic_year || '2026-27',
      };
    });
}

function executeAttendanceDemo(sql, params = []) {
  const s = sql.replace(/\s+/g, ' ').trim();

  if (s.startsWith('UPDATE leave_requests')) {
    const [status, leaveId] = params;
    const leave = leaveRequests.find((l) => l.leave_id === Number(leaveId));
    if (!leave) return [];
    leave.status = status;
    return [leave];
  }

  if (s.startsWith('INSERT INTO attendance_sessions')) {
    const [class_id, attendance_date, session_type] = params;
    let session = attendanceSessions.find(
      (x) => x.class_id === Number(class_id) && x.attendance_date === attendance_date && x.session_type === session_type
    );
    if (!session) {
      session = {
        session_id: attendanceSessions.reduce((m, r) => Math.max(m, r.session_id), 0) + 1,
        class_id: Number(class_id),
        attendance_date,
        session_type,
      };
      attendanceSessions.push(session);
    }
    return [{ session_id: session.session_id }];
  }

  if (s.startsWith('INSERT INTO student_attendance')) {
    const [session_id, student_id, status, remarks] = params;
    const existing = studentAttendance.find(
      (r) => r.session_id === Number(session_id) && r.student_id === Number(student_id)
    );
    if (existing) {
      existing.status = status;
      existing.remarks = remarks || null;
      return [existing];
    }
    const row = {
      attendance_id: studentAttendance.reduce((m, r) => Math.max(m, r.attendance_id), 0) + 1,
      session_id: Number(session_id),
      student_id: Number(student_id),
      status,
      remarks: remarks || null,
    };
    studentAttendance.push(row);
    return [row];
  }

  if (s.includes('FROM leave_requests')) {
    return [...leaveRequests].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  if (s.includes('AVG_ATTENDANCE') || s.includes('AS avg_attendance')) {
    const total = studentAttendance.length;
    const present = studentAttendance.filter((r) => r.status === 'Present').length;
    return [{ avg_attendance: total ? Number(((present / total) * 100).toFixed(2)) : 0 }];
  }

  if (s.includes('GROUP BY s.class_id')) {
    const sessMap = new Map(attendanceSessions.map((x) => [x.session_id, x]));
    const byClass = new Map();
    for (const r of studentAttendance) {
      const sess = sessMap.get(r.session_id);
      if (!sess) continue;
      if (!byClass.has(sess.class_id)) byClass.set(sess.class_id, { total: 0, present: 0 });
      const agg = byClass.get(sess.class_id);
      agg.total += 1;
      if (r.status === 'Present') agg.present += 1;
    }
    return Array.from(byClass.entries())
      .map(([class_id, agg]) => ({
        class_id,
        attendance_rate: agg.total ? Number(((agg.present / agg.total) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => a.class_id - b.class_id);
  }

  // Per-student attendance summary (with optional HAVING < threshold)
  const summary = computeAttendanceByStudent();
  const havingMatch = s.match(/HAVING\s+.*?<\s*(\d+)/i);
  const threshold = havingMatch ? Number(havingMatch[1]) : null;
  const filtered = threshold !== null ? summary.filter((r) => r.attendance_percentage < threshold) : summary;
  return filtered.sort((a, b) => a.attendance_percentage - b.attendance_percentage);
}

export function getDemoSnapshot() {
  const teacherAttendance = teachers.map((t) => {
    const daysRecorded = 30;
    const perDay = t.teacher_id % 2 === 0 ? 5 : 4;
    const totalAllotted = daysRecorded * perDay;
    const missed = (t.teacher_id % 3) * perDay;
    const totalTaken = totalAllotted - missed;
    return {
      teacher_id: t.teacher_id,
      days_recorded: daysRecorded,
      days_present: daysRecorded - (t.teacher_id % 3),
      total_allotted_sessions: totalAllotted,
      total_sessions_taken: totalTaken,
      session_completion_pct: Number(((totalTaken / totalAllotted) * 100).toFixed(2)),
    };
  });

  const facultySalaries = teachers.flatMap((t) =>
    ['2026-10', '2026-11', '2026-12'].map((month) => {
      const net = 4200 + t.teacher_id * 150;
      const isDue = month === '2026-12' && t.teacher_id % 3 === 0;
      const isPartial = month === '2026-12' && t.teacher_id % 4 === 0;
      const paid = isDue ? 0 : isPartial ? Math.round(net * 0.5) : net;
      return {
        teacher_id: t.teacher_id,
        salary_month: month,
        net_salary: net,
        paid_amount: paid,
        salary_due: net - paid,
        payment_status: isDue ? 'Pending' : isPartial ? 'Partial' : 'Paid',
      };
    })
  );

  return {
    classes,
    sections,
    subjects,
    exams,
    teachers,
    teacherSubjects,
    students,
    marks,
    feeCategories,
    feeStructures,
    studentFees,
    payments,
    discounts,
    attendanceSessions,
    studentAttendance,
    teacherAttendance,
    facultySalaries,
    leaveRequests,
  };
}

export function executeDemoQuery(dbKey, sql, params = []) {
  if (dbKey === 'academic') return executeAcademicDemo(sql, params);
  if (dbKey === 'finance') return executeFinanceDemo(sql);
  if (dbKey === 'attendance') return executeAttendanceDemo(sql, params);
  throw new Error(`Unknown database key: ${dbKey}`);
}
