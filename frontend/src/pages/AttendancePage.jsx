import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, CheckCircle2 } from 'lucide-react';
import api from '../services/api';
import { useRealtime } from '../context/RealtimeContext';
import DataTable from '../components/DataTable';

export default function AttendancePage() {
  const [tab, setTab] = useState('summary');
  const [summary, setSummary] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [rollDate, setRollDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessionType, setSessionType] = useState('Full Day');
  const [statuses, setStatuses] = useState({});
  const [submittingRoll, setSubmittingRoll] = useState(false);
  const [rollMsg, setRollMsg] = useState('');
  const [error, setError] = useState('');
  const { subscribe } = useRealtime();

  const loadData = useCallback(() => {
    Promise.all([
      api.get('/attendance/summary'),
      api.get('/attendance/leaves'),
      api.get('/academic/students'),
      api.get('/academic/classes'),
    ])
      .then(([s, l, st, cl]) => {
        setSummary(s.data.summary || []);
        setLeaves(l.data.leaves || []);
        setStudents(st.data.students || []);
        const clsList = cl.data.classes || [];
        setClasses(clsList);
        if (clsList.length && !selectedClass) {
          setSelectedClass(String(clsList[0].class_id));
        }
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load attendance records.'));
  }, [selectedClass]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribe((event) => {
      if (['attendance:marked', 'attendance:bulk_marked', 'leave:updated'].includes(event.type)) {
        loadData();
      }
    });
  }, [subscribe, loadData]);

  const classStudents = students.filter((s) => String(s.class_id) === String(selectedClass));

  const submitRollCall = async () => {
    if (!classStudents.length) return;
    setSubmittingRoll(true);
    setRollMsg('');
    setError('');
    try {
      const records = classStudents.map((s) => ({
        student_id: s.student_id,
        status: statuses[s.student_id] || 'Present',
      }));
      await api.post('/attendance/mark-bulk', {
        class_id: Number(selectedClass),
        attendance_date: rollDate,
        session_type: sessionType,
        records,
      });
      setRollMsg(`Roll-call submitted for ${records.length} student(s) and broadcast in real time.`);
      loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to submit live roll-call.');
    } finally {
      setSubmittingRoll(false);
    }
  };

  const updateLeaveStatus = async (leaveId, status) => {
    try {
      await api.patch(`/attendance/leaves/${leaveId}`, { status });
      loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update leave status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <CalendarCheck className="w-6 h-6 text-brand-600" />
            Attendance Management
          </h2>
          <p className="text-sm text-slate-500">Daily roll-call, attendance rates, and leave approvals</p>
        </div>

        <div className="flex bg-white border border-slate-200 rounded-lg p-1 gap-1">
          {[
            { id: 'summary', label: 'Student Attendance %' },
            { id: 'rollcall', label: 'Live Roll-Call' },
            { id: 'leaves', label: 'Leave Requests' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
                tab === t.id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div>}

      {tab === 'summary' && (
        <DataTable
          rows={summary}
          columns={[
            { key: 'admission_number', label: 'Admission #' },
            { key: 'student_name', label: 'Student' },
            { key: 'class_name', label: 'Class' },
            { key: 'present_sessions', label: 'Present' },
            { key: 'absent_sessions', label: 'Absent' },
            { key: 'total_sessions', label: 'Total Sessions' },
            {
              key: 'attendance_percentage',
              label: 'Attendance %',
              render: (val) => (
                <span
                  className={`font-semibold ${
                    Number(val) < 75 ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                >
                  {val}%
                </span>
              ),
            },
          ]}
        />
      )}

      {tab === 'rollcall' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Class</label>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
                >
                  {classes.map((c) => (
                    <option key={c.class_id} value={c.class_id}>
                      {c.class_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={rollDate}
                  onChange={(e) => setRollDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Session</label>
                <select
                  value={sessionType}
                  onChange={(e) => setSessionType(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
                >
                  <option value="Full Day">Full Day</option>
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                </select>
              </div>
            </div>

            <button
              onClick={submitRollCall}
              disabled={submittingRoll || !classStudents.length}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submittingRoll ? 'Submitting...' : `Submit Live Roll-Call (${classStudents.length})`}
            </button>
          </div>

          {rollMsg && <div className="p-3 rounded-lg bg-emerald-50 text-emerald-700 text-xs">{rollMsg}</div>}

          <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
            {classStudents.map((s) => {
              const current = statuses[s.student_id] || 'Present';
              return (
                <div key={s.student_id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{s.student_name}</p>
                    <p className="text-xs text-slate-400">{s.admission_number} · Section {s.section_name}</p>
                  </div>
                  <div className="flex gap-1.5">
                    {['Present', 'Absent', 'Late', 'Excused'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatuses((prev) => ({ ...prev, [s.student_id]: st }))}
                        className={`px-3 py-1 rounded-lg text-xs font-medium border transition ${
                          current === st
                            ? st === 'Absent'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : st === 'Late'
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {!classStudents.length && (
              <p className="p-6 text-center text-xs text-slate-400">No students found in this class.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'leaves' && (
        <DataTable
          rows={leaves}
          columns={[
            { key: 'leave_id', label: 'ID' },
            { key: 'applicant_type', label: 'Type' },
            { key: 'applicant_name', label: 'Applicant' },
            { key: 'start_date', label: 'Start', render: (v) => String(v).slice(0, 10) },
            { key: 'end_date', label: 'End', render: (v) => String(v).slice(0, 10) },
            { key: 'reason', label: 'Reason' },
            { key: 'status', label: 'Status' },
            {
              key: 'actions',
              label: 'Actions',
              render: (_, row) =>
                row.status === 'Pending' ? (
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => updateLeaveStatus(row.leave_id, 'Approved')}
                      className="px-2 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => updateLeaveStatus(row.leave_id, 'Rejected')}
                      className="px-2 py-1 text-xs rounded bg-rose-600 text-white hover:bg-rose-700"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">Processed</span>
                ),
            },
          ]}
        />
      )}
    </div>
  );
}
