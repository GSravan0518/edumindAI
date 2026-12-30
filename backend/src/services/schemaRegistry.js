export const DATABASE_SCHEMAS = {
  academic: {
    dbName: 'school_academic_db',
    dialect: 'PostgreSQL',
    description:
      'Stores students, teachers, classes, sections, subjects, teacher_subjects, exams, marks, assignments, library, transport, discipline/activities, and school events. Note: PostgreSQL string comparisons are case-sensitive. There is no single homeroom/class_teacher column on classes; use teacher_subjects to find all subject teachers assigned to a class.',
    tables: {
      academic_years: ['academic_year_id', 'year_name', 'start_date', 'end_date', 'status', 'created_at', 'updated_at'],
      classes: ['class_id', 'class_name', 'academic_year', 'academic_year_id'],
      sections: ['section_id', 'class_id', 'section_name'],
      teachers: ['teacher_id', 'teacher_name', 'email', 'phone', 'qualification'],
      students: [
        'student_id', 'admission_number', 'student_name', 'gender', 'date_of_birth',
        'class_id', 'section_id', 'parent_name', 'contact_number', 'email', 'admission_date',
      ],
      student_enrollments: [
        'enrollment_id', 'student_id', 'academic_year_id', 'class_id', 'section_id',
        'enrollment_status', 'enrollment_date', 'withdrawal_date', 'created_at', 'updated_at',
      ],
      student_promotions: [
        'promotion_id', 'student_id', 'from_academic_year_id', 'to_academic_year_id',
        'from_class_id', 'to_class_id', 'promotion_status', 'promoted_at', 'created_at',
      ],
      subjects: ['subject_id', 'subject_name'],
      teacher_subjects: ['id', 'teacher_id', 'subject_id', 'class_id', 'academic_year_id'],
      exams: ['exam_id', 'exam_name', 'exam_date', 'academic_year', 'academic_year_id'],
      marks: ['mark_id', 'student_id', 'exam_id', 'subject_id', 'marks_obtained', 'maximum_marks', 'academic_year_id'],
      assignments: ['assignment_id', 'title', 'subject_id', 'class_id', 'teacher_id', 'due_date', 'max_marks', 'academic_year_id'],
      assignment_submissions: ['submission_id', 'assignment_id', 'student_id', 'submitted_at', 'status', 'marks_awarded'],
      library_books: ['book_id', 'title', 'author', 'category', 'total_copies', 'available_copies'],
      library_issues: ['issue_id', 'book_id', 'student_id', 'issue_date', 'due_date', 'return_date', 'status'],
      transport_routes: ['route_id', 'route_name', 'vehicle_number', 'driver_name', 'monthly_fee'],
      student_transport: ['allocation_id', 'student_id', 'route_id', 'pickup_stop'],
      discipline_activities: ['record_id', 'student_id', 'record_type', 'title', 'event_date', 'action_taken'],
      school_events: ['event_id', 'title', 'event_type', 'event_date', 'description'],
    },
    allowedValues: {
      'academic_years.status': ['Completed', 'Active', 'Upcoming'],
      'students.gender': ['Male', 'Female', 'Other'],
      'student_enrollments.enrollment_status': ['Active', 'Promoted', 'Completed', 'Transferred', 'Withdrawn', 'Graduated'],
      'student_promotions.promotion_status': ['Promoted', 'Retained', 'Graduated'],
      'assignment_submissions.status': ['Submitted', 'Late', 'Pending'],
      'library_issues.status': ['Issued', 'Returned', 'Overdue'],
      'discipline_activities.record_type': ['Achievement', 'Sports', 'Competition', 'Disciplinary'],
      'school_events.event_type': ['Holiday', 'PTM', 'Exam', 'Announcement', 'Sports'],
    },
  },
  finance: {
    dbName: 'school_finance_db',
    dialect: 'MySQL',
    description: 'Stores fee_categories, fee_structures, student_fees, payments, discounts, faculty_salaries, and scholarships.',
    tables: {
      academic_years: ['academic_year_id', 'year_name', 'start_date', 'end_date', 'status', 'created_at', 'updated_at'],
      fee_categories: ['category_id', 'category_name'],
      fee_structures: ['fee_structure_id', 'class_id', 'category_id', 'amount', 'academic_year', 'academic_year_id'],
      student_fees: ['fee_id', 'student_id', 'fee_structure_id', 'total_fee', 'paid_amount', 'due_date', 'payment_status', 'academic_year_id'],
      payments: ['payment_id', 'fee_id', 'amount_paid', 'payment_method', 'payment_date', 'transaction_reference', 'academic_year_id'],
      discounts: ['discount_id', 'student_id', 'discount_amount', 'reason', 'academic_year_id'],
      faculty_salaries: [
        'salary_id', 'teacher_id', 'salary_month', 'base_salary', 'allowances', 'deductions',
        'net_salary', 'paid_amount', 'payment_date', 'payment_status', 'payment_method', 'transaction_reference', 'academic_year_id',
      ],
      scholarship_programs: ['program_id', 'program_name', 'min_average_marks', 'min_attendance_pct', 'award_amount'],
      scholarship_awards: ['award_id', 'program_id', 'student_id', 'academic_year', 'status', 'awarded_date', 'academic_year_id'],
    },
    allowedValues: {
      'student_fees.payment_status': ['Paid', 'Partial', 'Pending', 'Overdue'],
      'payments.payment_method': ['Card', 'Bank Transfer', 'UPI', 'Cash', 'Cheque'],
      'faculty_salaries.payment_status': ['Paid', 'Partial', 'Pending', 'Overdue'],
      'scholarship_awards.status': ['Pending', 'Approved', 'Rejected'],
    },
  },
  attendance: {
    dbName: 'school_attendance_db',
    dialect: 'PostgreSQL',
    description: 'Stores attendance_sessions, student_attendance, teacher_attendance, and leave_requests. Note: PostgreSQL string comparisons are case-sensitive.',
    tables: {
      academic_years: ['academic_year_id', 'year_name', 'start_date', 'end_date', 'status', 'created_at', 'updated_at'],
      attendance_sessions: ['session_id', 'class_id', 'attendance_date', 'session_type', 'academic_year_id'],
      student_attendance: ['attendance_id', 'session_id', 'student_id', 'status', 'remarks', 'academic_year_id'],
      teacher_attendance: ['attendance_id', 'teacher_id', 'attendance_date', 'status', 'sessions_allotted', 'sessions_taken', 'remarks', 'academic_year_id'],
      leave_requests: ['leave_id', 'student_id', 'teacher_id', 'applicant_type', 'start_date', 'end_date', 'reason', 'status', 'created_at', 'academic_year_id'],
    },
    allowedValues: {
      'attendance_sessions.session_type': ['Morning', 'Afternoon', 'Full Day'],
      'student_attendance.status': ['Present', 'Absent', 'Late', 'Excused'],
      'teacher_attendance.status': ['Present', 'Absent', 'On Leave', 'Late'],
      'leave_requests.applicant_type': ['Student', 'Teacher'],
      'leave_requests.status': ['Pending', 'Approved', 'Rejected'],
    },
  },
};

export function getDatabaseRelationshipGraph() {
  return {
    crossDatabaseKeys: [
      {
        key: 'student_id',
        links: [
          'academic.students(student_id)',
          'academic.marks(student_id)',
          'academic.assignment_submissions(student_id)',
          'academic.library_issues(student_id)',
          'academic.student_transport(student_id)',
          'academic.discipline_activities(student_id)',
          'finance.student_fees(student_id)',
          'finance.discounts(student_id)',
          'finance.scholarship_awards(student_id)',
          'attendance.student_attendance(student_id)',
          'attendance.leave_requests(student_id)',
        ],
      },
      {
        key: 'teacher_id',
        links: [
          'academic.teachers(teacher_id)',
          'academic.teacher_subjects(teacher_id)',
          'academic.assignments(teacher_id)',
          'finance.faculty_salaries(teacher_id)',
          'attendance.teacher_attendance(teacher_id)',
          'attendance.leave_requests(teacher_id)',
        ],
      },
      {
        key: 'class_id',
        links: [
          'academic.classes(class_id)',
          'academic.sections(class_id)',
          'academic.students(class_id)',
          'academic.teacher_subjects(class_id)',
          'academic.assignments(class_id)',
          'finance.fee_structures(class_id)',
          'attendance.attendance_sessions(class_id)',
        ],
      },
    ],
  };
}

export function getSchemaPromptText() {
  return Object.entries(DATABASE_SCHEMAS)
    .map(([key, db]) => {
      const tableLines = Object.entries(db.tables)
        .map(([table, cols]) => `  - ${table}(${cols.join(', ')})`)
        .join('\n');
      const enumLines = db.allowedValues
        ? '\nAllowed exact values (case-sensitive in PostgreSQL):\n' +
          Object.entries(db.allowedValues)
            .map(([col, vals]) => `  - ${col}: ${vals.map((v) => `'${v}'`).join(', ')}`)
            .join('\n')
        : '';
      return `Database key: "${key}" (${db.dbName} - ${db.dialect})\n${db.description}\nTables:\n${tableLines}${enumLines}`;
    })
    .join('\n\n');
}
