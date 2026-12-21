import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import api from '../services/api';
import DataTable from '../components/DataTable';

export default function AcademicPage() {
  const [tab, setTab] = useState('students');
  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [marks, setMarks] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.get('/academic/students'),
      api.get('/academic/teachers'),
      api.get('/academic/marks'),
    ])
      .then(([s, t, m]) => {
        setStudents(s.data.students || []);
        setTeachers(t.data.teachers || []);
        setMarks(m.data.marks || []);
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load academic records.'));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-brand-600" />
            Academic Management
          </h2>
          <p className="text-sm text-slate-500">Students, teachers, and exam performance</p>
        </div>

        <div className="flex bg-white border border-slate-200 rounded-lg p-1 gap-1">
          {['students', 'teachers', 'marks'].map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold capitalize transition ${
                tab === t ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div>}

      {tab === 'students' && (
        <DataTable
          rows={students}
          columns={[
            { key: 'admission_number', label: 'Admission #' },
            { key: 'student_name', label: 'Student Name' },
            { key: 'class_name', label: 'Class' },
            { key: 'section_name', label: 'Section' },
            { key: 'gender', label: 'Gender' },
            { key: 'parent_name', label: 'Parent' },
            { key: 'contact_number', label: 'Contact' },
          ]}
        />
      )}

      {tab === 'teachers' && (
        <DataTable
          rows={teachers}
          columns={[
            { key: 'teacher_id', label: 'ID' },
            { key: 'teacher_name', label: 'Name' },
            { key: 'qualification', label: 'Qualification' },
            { key: 'subjects', label: 'Subjects' },
            { key: 'email', label: 'Email' },
            { key: 'phone', label: 'Phone' },
          ]}
        />
      )}

      {tab === 'marks' && (
        <DataTable
          rows={marks}
          columns={[
            { key: 'admission_number', label: 'Admission #' },
            { key: 'student_name', label: 'Student' },
            { key: 'class_name', label: 'Class' },
            { key: 'exam_name', label: 'Exam' },
            { key: 'subject_name', label: 'Subject' },
            {
              key: 'marks_obtained',
              label: 'Marks',
              render: (val, row) => (
                <span className={Number(val) < 40 ? 'font-semibold text-rose-600' : 'text-slate-800'}>
                  {val} / {row.maximum_marks}
                </span>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
