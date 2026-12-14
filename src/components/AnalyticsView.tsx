import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AnalyticsOverview, MonthlyAnalytics, WeeklyAnalytics } from '../lib/types';
import {
  CalendarCategoryChart,
  MonthlyActivityChart,
  PriorityDistributionChart,
  WeeklyTrendChart,
} from './Charts';

export function AnalyticsView({ isDark }: { isDark: boolean }) {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [weekly, setWeekly] = useState<WeeklyAnalytics | null>(null);
  const [monthly, setMonthly] = useState<MonthlyAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.request<AnalyticsOverview>('/api/analytics/overview'),
      api.request<WeeklyAnalytics>('/api/analytics/weekly'),
      api.request<MonthlyAnalytics>('/api/analytics/monthly'),
    ])
      .then(([ov, wk, mo]) => {
        setOverview(ov);
        setWeekly(wk);
        setMonthly(mo);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold">Productivity Analytics</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Computed live from your SQLite workspace records — zero simulated figures.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Tasks</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
            {loading ? '—' : overview?.total_tasks ?? 0}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Completed</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {loading ? '—' : overview?.completed_tasks ?? 0}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
            {loading ? '—' : overview?.pending_tasks ?? 0}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overdue</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1 text-red-600 dark:text-red-400">
            {loading ? '—' : overview?.overdue_tasks ?? 0}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Completion %</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1 text-blue-600 dark:text-blue-400">
            {loading ? '—' : `${overview?.completion_percentage ?? 0}%`}
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">Weekly Task & Event Activity</h2>
          <WeeklyTrendChart data={weekly} isDark={isDark} />
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">4-Week Productivity Trend</h2>
          <MonthlyActivityChart data={monthly} isDark={isDark} />
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">Task Priority Distribution</h2>
          <PriorityDistributionChart distribution={overview?.priority_distribution ?? null} isDark={isDark} />
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">Calendar Time by Category</h2>
          <CalendarCategoryChart categories={overview?.calendar_categories ?? []} isDark={isDark} />
        </div>
      </div>
    </div>
  );
}
