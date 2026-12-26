export const DATABASE_SCHEMAS = {
  academic: {
    dbName: 'school_academic_db',
    dialect: 'PostgreSQL',
    description: 'Stores students, teachers, classes, sections, subjects, teacher_subjects, exams, and marks.',
    tables: {
      classes: ['class_id', 'class_name', 'academic_year'],
      sections: ['section_id', 'class_id', 'section_name'],
      teachers: ['teacher_id', 'teacher_name', 'email', 'phone', 'qualification'],
      students: [
        'student_id', 'admission_number', 'student_name', 'gender', 'date_of_birth',
        'class_id', 'section_id', 'parent_name', 'contact_number', 'email', 'admission_date',
      ],
      subjects: ['subject_id', 'subject_name'],
      teacher_subjects: ['id', 'teacher_id', 'subject_id', 'class_id'],
      exams: ['exam_id', 'exam_name', 'exam_date', 'academic_year'],
      marks: ['mark_id', 'student_id', 'exam_id', 'subject_id', 'marks_obtained', 'maximum_marks'],
    },
  },
  finance: {
    dbName: 'school_finance_db',
    dialect: 'MySQL',
    description: 'Stores fee_categories, fee_structures, student_fees, payments, and discounts.',
    tables: {
      fee_categories: ['category_id', 'category_name'],
      fee_structures: ['fee_structure_id', 'class_id', 'category_id', 'amount', 'academic_year'],
      student_fees: ['fee_id', 'student_id', 'fee_structure_id', 'total_fee', 'paid_amount', 'due_date', 'payment_status'],
      payments: ['payment_id', 'fee_id', 'amount_paid', 'payment_method', 'payment_date', 'transaction_reference'],
      discounts: ['discount_id', 'student_id', 'discount_amount', 'reason'],
      faculty_salaries: [
        'salary_id', 'teacher_id', 'salary_month', 'base_salary', 'allowances', 'deductions',
        'net_salary', 'paid_amount', 'payment_date', 'payment_status', 'payment_method', 'transaction_reference',
      ],
    },
  },
  attendance: {
    dbName: 'school_attendance_db',
    dialect: 'PostgreSQL',
    description: 'Stores attendance_sessions, student_attendance, teacher_attendance, and leave_requests.',
    tables: {
      attendance_sessions: ['session_id', 'class_id', 'attendance_date', 'session_type'],
      student_attendance: ['attendance_id', 'session_id', 'student_id', 'status', 'remarks'],
      teacher_attendance: ['attendance_id', 'teacher_id', 'attendance_date', 'status', 'sessions_allotted', 'sessions_taken', 'remarks'],
      leave_requests: ['leave_id', 'student_id', 'teacher_id', 'applicant_type', 'start_date', 'end_date', 'reason', 'status', 'created_at'],
    },
  },
};

export function getSchemaPromptText() {
  return Object.entries(DATABASE_SCHEMAS)
    .map(([key, db]) => {
      const tableLines = Object.entries(db.tables)
        .map(([table, cols]) => `  - ${table}(${cols.join(', ')})`)
        .join('\n');
      return `Database key: "${key}" (${db.dbName} - ${db.dialect})\n${db.description}\nTables:\n${tableLines}`;
    })
    .join('\n\n');
}
