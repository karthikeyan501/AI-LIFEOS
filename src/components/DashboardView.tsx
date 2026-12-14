import {
  ArrowUpRight,
  Bell,
  Calendar,
  CheckSquare,
  FileText,
  Send,
  StickyNote,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type {
  AnalyticsOverview,
  CalendarEvent,
  ModuleId,
  Note,
  Reminder,
  User,
  WeeklyAnalytics,
} from '../lib/types';
import { WeeklyTrendChart } from './Charts';

interface DashboardViewProps {
  user: User;
  isDark: boolean;
  onNavigate: (module: ModuleId) => void;
  onQuickPrompt: (prompt: string) => void;
}

export function DashboardView({
  user,
  isDark,
  onNavigate,
  onQuickPrompt,
}: DashboardViewProps) {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [weekly, setWeekly] = useState<WeeklyAnalytics | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickInput, setQuickInput] = useState('');
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [ov, wk, evRes, remRes, noteRes] = await Promise.all([
          api.request<AnalyticsOverview>('/api/analytics/overview'),
          api.request<WeeklyAnalytics>('/api/analytics/weekly'),
          api.request<{ events: CalendarEvent[] }>('/api/calendar/events'),
          api.request<{ reminders: Reminder[] }>('/api/reminders?include_completed=false'),
          api.request<{ notes: Note[] }>('/api/notes?archived=false'),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setWeekly(wk);

        const todayPrefix = new Date().toISOString().slice(0, 10);
        const todaysOrUpcoming = evRes.events.filter((e) => e.end_time.slice(0, 10) >= todayPrefix);
        setEvents(todaysOrUpcoming.slice(0, 5));
        setReminders(remRes.reminders.slice(0, 5));
        setNotes(noteRes.notes.slice(0, 4));
      } catch {
        // handled cleanly by empty states
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleQuickSubmit(e: FormEvent) {
    e.preventDefault();
    if (!quickInput.trim()) return;
    onQuickPrompt(quickInput.trim());
    setQuickInput('');
  }

  const formattedDate = clock.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const formattedTime = clock.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formattedDate} <span aria-hidden="true">·</span> {formattedTime}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight mt-1">
            Welcome back, {user.display_name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>New Task</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Schedule Event</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Upload Doc</span>
          </button>
        </div>
      </div>

      {/* Inline AI Command Bar */}
      <form
        onSubmit={handleQuickSubmit}
        className="flex items-center gap-3 p-2 pl-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
      >
        <input
          type="text"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder='Command AI LifeOS — e.g. "Create a high-priority task to review Q4 roadmap"'
          className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-slate-400"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <span>Ask Assistant</span>
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Tasks</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
            {loading ? '—' : overview?.total_tasks ?? 0}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {overview?.pending_tasks ?? 0} pending
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Completion Rate</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {loading ? '—' : `${overview?.completion_percentage ?? 0}%`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {overview?.completed_tasks ?? 0} completed
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overdue Tasks</p>
          <p
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              (overview?.overdue_tasks ?? 0) > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {loading ? '—' : overview?.overdue_tasks ?? 0}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {(overview?.overdue_tasks ?? 0) > 0 ? 'Attention needed' : 'On schedule'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Knowledge Assets</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
            {loading ? '—' : (overview?.active_notes ?? 0) + (overview?.documents_count ?? 0)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {overview?.active_notes ?? 0} notes · {overview?.documents_count ?? 0} docs
          </p>
        </div>
      </div>

      {/* Main 2-column content */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold">Weekly Productivity</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tasks completed, created, and scheduled events over the past 7 days
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <span>Full Analytics</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <WeeklyTrendChart data={weekly} isDark={isDark} />
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Upcoming Schedule</h2>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Calendar
            </button>
          </div>

          {events.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
              <Calendar className="w-6 h-6 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No upcoming events</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Schedule meetings or focus blocks on your calendar.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {events.map((ev) => (
                <li key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{ev.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {ev.category} · {new Date(ev.start_time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom 2-column strip: Reminders + Recent Notes */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Active Reminders</h2>
            <button
              type="button"
              onClick={() => onNavigate('reminders')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          {reminders.length === 0 ? (
            <div className="py-8 text-center">
              <Bell className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">No active reminders scheduled.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {reminders.map((r) => (
                <li key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{r.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(r.remind_at).toLocaleString()} · {r.recurrence === 'none' ? 'One-time' : `Repeats ${r.recurrence}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Recent Notes</h2>
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Notes
            </button>
          </div>
          {notes.length === 0 ? (
            <div className="py-8 text-center">
              <StickyNote className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">No notes yet. Capture ideas or meeting notes.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {notes.map((n) => (
                <li key={n.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium truncate">{n.title}</p>
                    <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {n.category}{n.is_pinned ? ' · Pinned' : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {n.content || 'Empty note'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
