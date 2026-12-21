import { useCallback, useEffect, useState } from 'react';
import { Users, DollarSign, AlertCircle, CalendarCheck, Database, Activity } from 'lucide-react';
import api from '../services/api';
import { useRealtime } from '../context/RealtimeContext';
import StatCard from '../components/StatCard';
import DynamicChart from '../components/DynamicChart';

export default function DashboardPage() {
  const [overview, setOverview] = useState(null);
  const [health, setHealth] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState('');
  const { connected, events, subscribe } = useRealtime();

  const fetchOverview = useCallback(() => {
    Promise.all([api.get('/dashboard/overview'), api.get('/health').catch((e) => e.response)])
      .then(([ovRes, healthRes]) => {
        setOverview(ovRes.data);
        setHealth(healthRes?.data || null);
        setLastUpdated(new Date());
      })
      .catch((err) => {
        setError(err.response?.data?.error || 'Failed to load dashboard data.');
      });
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    return subscribe((event) => {
      if (
        ['payment:recorded', 'attendance:marked', 'attendance:bulk_marked', 'student:created', 'mark:updated'].includes(
          event.type
        )
      ) {
        fetchOverview();
      }
    });
  }, [subscribe, fetchOverview]);

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
        {error}
      </div>
    );
  }

  if (!overview) {
    return <div className="text-sm text-slate-500">Loading cross-database analytics...</div>;
  }

  const { kpis, charts } = overview;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-bold text-slate-900">School Analytics Overview</h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                connected ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              {connected ? 'LIVE' : 'OFFLINE'}
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Live school metrics across Academics, Finance, and Attendance
            {lastUpdated && ` · Updated ${lastUpdated.toLocaleTimeString()}`}
          </p>
        </div>

        {health?.databases && (
          <div className="flex flex-wrap gap-2">
            {Object.entries(health.databases).map(([name, info]) => (
              <span
                key={name}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                  info.status === 'connected'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <Database className="w-3 h-3" />
                {name.replace('school_', '').replace('_db', '')} ({info.status})
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Total Students"
          value={kpis.totalStudents}
          subtitle="Active student enrollments"
          icon={Users}
          color="indigo"
        />
        <StatCard
          title="Fees Collected"
          value={`$${kpis.totalCollected.toLocaleString()}`}
          subtitle="Total tuition & fees paid"
          icon={DollarSign}
          color="emerald"
        />
        <StatCard
          title="Pending Balance"
          value={`$${kpis.totalPending.toLocaleString()}`}
          subtitle="Outstanding student fees"
          icon={AlertCircle}
          color="rose"
        />
        <StatCard
          title="Avg Attendance"
          value={`${kpis.avgAttendance}%`}
          subtitle="Across all sessions"
          icon={CalendarCheck}
          color="amber"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DynamicChart
          chart={{
            type: 'bar',
            title: 'Average Marks by Subject',
            xKey: 'subject_name',
            yKeys: ['average_marks'],
          }}
          data={charts.subjectAverageMarks}
        />
        <DynamicChart
          chart={{
            type: 'bar',
            title: 'Attendance Rate by Grade',
            xKey: 'className',
            yKeys: ['attendance_rate'],
          }}
          data={charts.classAttendance}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DynamicChart
          chart={{
            type: 'pie',
            title: 'Fee Payment Status Distribution',
            xKey: 'status',
            yKeys: ['count'],
          }}
          data={charts.feeByStatus}
        />

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
              <Activity className="w-4 h-4 text-brand-600" />
              Live School Activity Stream
            </h3>
            <span className="text-xs text-slate-400">{events.length} recent</span>
          </div>
          <div className="space-y-2 overflow-y-auto max-h-64 pr-1">
            {events.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Waiting for live school events (payments, attendance, marks, alerts)...
              </p>
            ) : (
              events.slice(0, 8).map((ev) => (
                <div key={ev.id} className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{ev.title}</p>
                    <p className="text-slate-600">{ev.message}</p>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
