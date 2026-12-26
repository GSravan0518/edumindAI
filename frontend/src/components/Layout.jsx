import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BrainCircuit,
  LayoutDashboard,
  GraduationCap,
  Wallet,
  CalendarCheck,
  ShieldAlert,
  Bell,
  Radio,
  X,
  LogOut,
  Database,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import ChatbotAvatar from './ChatbotAvatar';

const navItems = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/alerts', label: 'Risk & Alerts', icon: ShieldAlert },
  { to: '/academic', label: 'Academics', icon: GraduationCap },
  { to: '/finance', label: 'Finance', icon: Wallet },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const { connected, events, unreadCount, toasts, markAllRead, clearEvents, dismissToast } =
    useRealtime();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const toggleDrawer = () => {
    const next = !drawerOpen;
    setDrawerOpen(next);
    if (next) markAllRead();
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="p-5 flex items-center gap-3 border-b border-slate-800 text-left hover:bg-slate-800/50 transition"
        >
          <div className="p-2 rounded-xl bg-brand-600 text-white">
            <BrainCircuit className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight">EduMind AI</h1>
            <p className="text-xs text-slate-400">Intelligent School OS</p>
          </div>
        </button>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-slate-400">
              <Radio className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400 animate-pulse' : 'text-amber-400'}`} />
              <span>{connected ? 'Live Sync Active' : 'Reconnecting...'}</span>
            </span>
            <button
              onClick={toggleDrawer}
              title="Live Notifications"
              className="relative p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            >
              <Bell className="w-3.5 h-3.5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            <span>All School Systems Connected</span>
          </div>
          <div className="flex items-center justify-between bg-slate-800/70 rounded-lg p-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user?.name}</p>
              <p className="text-[11px] text-slate-400 capitalize">{user?.role}</p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-700/60 transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6 lg:p-8">
        <Outlet />
      </main>

      {drawerOpen && (
        <div className="fixed inset-y-0 right-0 w-80 sm:w-96 bg-white border-l border-slate-200 shadow-2xl z-40 flex flex-col">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-900 text-sm">Live Activity & Alerts</h3>
              <p className="text-xs text-slate-500">Real-time updates across school operations</p>
            </div>
            <div className="flex items-center gap-2">
              {events.length > 0 && (
                <button onClick={clearEvents} className="text-xs text-slate-500 hover:text-slate-800">
                  Clear
                </button>
              )}
              <button onClick={() => setDrawerOpen(false)} className="p-1 rounded hover:bg-slate-100">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {events.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                No live events yet. Record a payment, mark attendance, or trigger an alert to see real-time updates.
              </p>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                    ev.severity === 'critical'
                      ? 'bg-rose-50 border-rose-200'
                      : ev.severity === 'warning'
                        ? 'bg-amber-50 border-amber-200'
                        : ev.severity === 'success'
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>{ev.title}</span>
                    <span className="text-[10px] font-normal text-slate-500">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-600">{ev.message}</p>
                  {ev.actor && (
                    <p className="text-[10px] text-slate-400">
                      By {ev.actor.name} ({ev.actor.role})
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto bg-slate-900 text-white rounded-xl p-3.5 shadow-xl border border-slate-700 flex items-start justify-between gap-3"
            >
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-emerald-400">{t.title}</p>
                <p className="text-slate-200">{t.message}</p>
              </div>
              <button onClick={() => dismissToast(t.id)} className="text-slate-400 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {location.pathname !== '/' && (
        <button
          type="button"
          onClick={() => navigate('/')}
          title="Open EduMind AI Assistant"
          className="fixed bottom-6 right-6 z-40 group flex items-center gap-2.5 bg-white hover:bg-brand-50 border border-slate-200 rounded-full p-1.5 pr-3.5 shadow-lg hover:shadow-xl transition"
        >
          <ChatbotAvatar size="md" showStatus />
          <span className="text-xs font-semibold text-slate-800 group-hover:text-brand-700">
            Ask EduMind AI
          </span>
        </button>
      )}
    </div>
  );
}
