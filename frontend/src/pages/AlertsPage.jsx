import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Download, Send, RefreshCw, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useRealtime } from '../context/RealtimeContext';
import { exportRowsToCsv } from '../utils/exportCsv';

const badgeStyles = {
  Critical: 'bg-rose-100 text-rose-700 border-rose-200',
  High: 'bg-amber-100 text-amber-700 border-amber-200',
  Moderate: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  Low: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

export default function AlertsPage() {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [notifyingId, setNotifyingId] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const { subscribe } = useRealtime();

  const loadRisk = useCallback(() => {
    setLoading(true);
    api
      .get('/alerts/risk')
      .then((res) => {
        setData(res.data);
        setError('');
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to compute real-time risk alerts.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadRisk();
  }, [loadRisk]);

  useEffect(() => {
    return subscribe((event) => {
      if (['payment:recorded', 'attendance:marked', 'attendance:bulk_marked', 'mark:updated'].includes(event.type)) {
        loadRisk();
      }
    });
  }, [subscribe, loadRisk]);

  const sendIntervention = async (student) => {
    setNotifyingId(student.student_id);
    setStatusMsg('');
    try {
      await api.post('/alerts/notify', {
        student_id: student.student_id,
        student_name: student.student_name,
        risk_level: student.risk_level,
        channel: student.balance_due > 0 && student.risk_score < 70 ? 'Fee Reminder' : 'Parent SMS/Email',
        note: student.factors.join('; ').slice(0, 280),
      });
      setStatusMsg(`Real-time intervention alert dispatched for ${student.student_name}.`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to dispatch intervention.');
    } finally {
      setNotifyingId(null);
    }
  };

  const alerts = (data?.alerts || []).filter((a) => (filter === 'All' ? true : a.risk_level === filter));
  const summary = data?.summary || { totalEvaluated: 0, critical: 0, high: 0, moderate: 0, low: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-rose-600" />
            Real-Time Student Risk & Early-Warning Center
          </h2>
          <p className="text-sm text-slate-500">
            Live composite risk scoring across Academic marks, Finance fee balances, and Attendance rates
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadRisk}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => exportRowsToCsv('edumind-risk-alerts.csv', alerts)}
            disabled={!alerts.length}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
      {statusMsg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{statusMsg}</div>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'Critical Risk', count: summary.critical, tone: 'text-rose-600 bg-rose-50 border-rose-200' },
          { label: 'High Risk', count: summary.high, tone: 'text-amber-600 bg-amber-50 border-amber-200' },
          { label: 'Moderate Risk', count: summary.moderate, tone: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
          { label: 'Low Risk', count: summary.low, tone: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
        ].map((card) => (
          <div key={card.label} className={`rounded-2xl border p-4 ${card.tone}`}>
            <p className="text-xs font-medium opacity-80">{card.label}</p>
            <p className="text-2xl font-bold mt-1">{card.count}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {['All', 'Critical', 'High', 'Moderate', 'Low'].map((level) => (
          <button
            key={level}
            onClick={() => setFilter(level)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
              filter === level
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {level}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Class</th>
              <th className="py-3 px-4">Risk Score</th>
              <th className="py-3 px-4">Attendance</th>
              <th className="py-3 px-4">Avg Marks</th>
              <th className="py-3 px-4">Fee Balance</th>
              <th className="py-3 px-4">Detected Factors</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {alerts.map((s) => (
              <tr key={s.student_id} className="hover:bg-slate-50/70">
                <td className="py-3 px-4">
                  <p className="font-semibold text-slate-900">{s.student_name}</p>
                  <p className="text-xs text-slate-400">{s.admission_number} · {s.parent_name}</p>
                </td>
                <td className="py-3 px-4 text-xs text-slate-600">
                  {s.class_name} {s.section_name}
                </td>
                <td className="py-3 px-4">
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeStyles[s.risk_level]}`}>
                    <AlertTriangle className="w-3 h-3" />
                    {s.risk_score} ({s.risk_level})
                  </span>
                </td>
                <td className="py-3 px-4 text-xs font-medium">
                  {s.attendance_percentage !== null ? `${s.attendance_percentage}%` : '—'}
                </td>
                <td className="py-3 px-4 text-xs font-medium">
                  {s.average_marks !== null ? `${s.average_marks}` : '—'}
                </td>
                <td className="py-3 px-4 text-xs font-medium">
                  {s.balance_due > 0 ? `$${s.balance_due.toLocaleString()}` : '$0'}
                </td>
                <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                  {s.factors.length ? s.factors.join(' · ') : 'No risk triggers'}
                </td>
                <td className="py-3 px-4 text-right">
                  {s.risk_score >= 20 && (
                    <button
                      onClick={() => sendIntervention(s)}
                      disabled={notifyingId === s.student_id}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />
                      {notifyingId === s.student_id ? 'Sending...' : 'Notify'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && alerts.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                  No students match this risk filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
