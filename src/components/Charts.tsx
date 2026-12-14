import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { useEffect, useRef } from 'react';
import type { MonthlyAnalytics, WeeklyAnalytics } from '../lib/types';

Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
);

function getThemeColors(isDark: boolean) {
  return {
    text: isDark ? '#94A3B8' : '#475569',
    grid: isDark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(15, 23, 42, 0.08)',
  };
}

export function WeeklyTrendChart({
  data,
  isDark,
}: {
  data: WeeklyAnalytics | null;
  isDark: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    chartRef.current?.destroy();
    const theme = getThemeColors(isDark);

    chartRef.current = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: data.days.map((d) => d.label),
        datasets: [
          {
            label: 'Completed',
            data: data.days.map((d) => d.completed),
            backgroundColor: '#2563EB',
            borderRadius: 4,
          },
          {
            label: 'Created',
            data: data.days.map((d) => d.created),
            backgroundColor: isDark ? '#334155' : '#CBD5E1',
            borderRadius: 4,
          },
          {
            label: 'Events',
            data: data.days.map((d) => d.events),
            backgroundColor: '#16A34A',
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: theme.text, boxWidth: 10, padding: 14 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: theme.text },
          },
          y: {
            beginAtZero: true,
            ticks: { color: theme.text, precision: 0 },
            grid: { color: theme.grid },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [data, isDark]);

  const hasAny = data?.days.some((d) => d.created > 0 || d.completed > 0 || d.events > 0);

  if (!data || !hasAny) {
    return (
      <div className="h-60 flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No weekly activity recorded yet</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Create or complete tasks and calendar events to view your 7-day productivity trend.
        </p>
      </div>
    );
  }

  return (
    <div className="h-60 w-full">
      <canvas ref={canvasRef} />
    </div>
  );
}

export function MonthlyActivityChart({
  data,
  isDark,
}: {
  data: MonthlyAnalytics | null;
  isDark: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    chartRef.current?.destroy();
    const theme = getThemeColors(isDark);

    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels: data.weeks.map((w) => `Week of ${w.week}`),
        datasets: [
          {
            label: 'Completed Tasks',
            data: data.weeks.map((w) => w.completed),
            borderColor: '#2563EB',
            backgroundColor: 'rgba(37, 99, 235, 0.15)',
            tension: 0.3,
            fill: false,
          },
          {
            label: 'Created Tasks',
            data: data.weeks.map((w) => w.created),
            borderColor: '#D97706',
            tension: 0.3,
            fill: false,
          },
          {
            label: 'Calendar Events',
            data: data.weeks.map((w) => w.events),
            borderColor: '#16A34A',
            tension: 0.3,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: theme.text, boxWidth: 10, padding: 14 },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: theme.text } },
          y: {
            beginAtZero: true,
            ticks: { color: theme.text, precision: 0 },
            grid: { color: theme.grid },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [data, isDark]);

  const hasAny = data?.weeks.some((w) => w.created > 0 || w.completed > 0 || w.events > 0);
  if (!data || !hasAny) {
    return (
      <div className="h-60 flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No monthly trend data yet</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Weekly aggregates appear automatically as your tasks and events accumulate.
        </p>
      </div>
    );
  }

  return (
    <div className="h-60 w-full">
      <canvas ref={canvasRef} />
    </div>
  );
}

export function PriorityDistributionChart({
  distribution,
  isDark,
}: {
  distribution: Record<string, number> | null;
  isDark: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  const values = distribution
    ? [
        distribution.Low || 0,
        distribution.Medium || 0,
        distribution.High || 0,
        distribution.Urgent || 0,
      ]
    : [0, 0, 0, 0];
  const total = values.reduce((a, b) => a + b, 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || total === 0) return;

    chartRef.current?.destroy();
    const theme = getThemeColors(isDark);

    chartRef.current = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: ['Low', 'Medium', 'High', 'Urgent'],
        datasets: [
          {
            data: values,
            backgroundColor: ['#64748B', '#2563EB', '#D97706', '#DC2626'],
            borderColor: isDark ? '#111827' : '#FFFFFF',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: theme.text, boxWidth: 10, padding: 14 },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [distribution, isDark, total]);

  if (total === 0) {
    return (
      <div className="h-60 flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No task priorities to display</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Add tasks with Low, Medium, High, or Urgent priority.
        </p>
      </div>
    );
  }

  return (
    <div className="h-60 w-full">
      <canvas ref={canvasRef} />
    </div>
  );
}

export function CalendarCategoryChart({
  categories,
  isDark,
}: {
  categories: Array<{ category: string; count: number }>;
  isDark: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || categories.length === 0) return;

    chartRef.current?.destroy();
    const theme = getThemeColors(isDark);

    chartRef.current = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: categories.map((c) => c.category),
        datasets: [
          {
            label: 'Scheduled Events',
            data: categories.map((c) => c.count),
            backgroundColor: '#3B82F6',
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { color: theme.text, precision: 0 },
            grid: { color: theme.grid },
          },
          y: {
            grid: { display: false },
            ticks: { color: theme.text },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [categories, isDark]);

  if (categories.length === 0) {
    return (
      <div className="h-60 flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No calendar activity yet</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Schedule events on your Smart Calendar to see time allocation by category.
        </p>
      </div>
    );
  }

  return (
    <div className="h-60 w-full">
      <canvas ref={canvasRef} />
    </div>
  );
}
