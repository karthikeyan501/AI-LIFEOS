import type Database from 'better-sqlite3';

export function getAnalyticsOverview(db: Database.Database, userId: number) {
  const nowIso = new Date().toISOString();

  const totalRow = db
    .prepare('SELECT COUNT(*) AS count FROM tasks WHERE user_id = ?')
    .get(userId) as { count: number };
  const completedRow = db
    .prepare("SELECT COUNT(*) AS count FROM tasks WHERE user_id = ? AND status = 'Completed'")
    .get(userId) as { count: number };
  const pendingRow = db
    .prepare("SELECT COUNT(*) AS count FROM tasks WHERE user_id = ? AND status != 'Completed'")
    .get(userId) as { count: number };
  const overdueRow = db
    .prepare(
      "SELECT COUNT(*) AS count FROM tasks WHERE user_id = ? AND status != 'Completed' AND due_date IS NOT NULL AND due_date < ?"
    )
    .get(userId, nowIso) as { count: number };

  const totalTasks = totalRow.count;
  const completedTasks = completedRow.count;
  const pendingTasks = pendingRow.count;
  const overdueTasks = overdueRow.count;
  const completionPercentage =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 1000) / 10 : 0;

  const priorityRows = db
    .prepare(
      'SELECT priority, COUNT(*) AS count FROM tasks WHERE user_id = ? GROUP BY priority'
    )
    .all(userId) as Array<{ priority: string; count: number }>;

  const priorityDistribution: Record<string, number> = {
    Low: 0,
    Medium: 0,
    High: 0,
    Urgent: 0,
  };
  for (const r of priorityRows) {
    priorityDistribution[r.priority] = r.count;
  }

  const upcomingEventsRow = db
    .prepare('SELECT COUNT(*) AS count FROM calendar_events WHERE user_id = ? AND end_time >= ?')
    .get(userId, nowIso) as { count: number };

  const calendarCategoryRows = db
    .prepare(
      'SELECT category, COUNT(*) AS count FROM calendar_events WHERE user_id = ? GROUP BY category'
    )
    .all(userId) as Array<{ category: string; count: number }>;

  const notesRow = db
    .prepare('SELECT COUNT(*) AS count FROM notes WHERE user_id = ? AND is_archived = 0')
    .get(userId) as { count: number };

  const docsRow = db
    .prepare('SELECT COUNT(*) AS count FROM documents WHERE user_id = ?')
    .get(userId) as { count: number };

  const activeRemindersRow = db
    .prepare('SELECT COUNT(*) AS count FROM reminders WHERE user_id = ? AND is_completed = 0')
    .get(userId) as { count: number };

  return {
    total_tasks: totalTasks,
    completed_tasks: completedTasks,
    pending_tasks: pendingTasks,
    overdue_tasks: overdueTasks,
    completion_percentage: completionPercentage,
    priority_distribution: priorityDistribution,
    upcoming_events: upcomingEventsRow.count,
    calendar_categories: calendarCategoryRows,
    active_notes: notesRow.count,
    documents_count: docsRow.count,
    active_reminders: activeRemindersRow.count,
  };
}

export function getWeeklyAnalytics(db: Database.Database, userId: number) {
  const days: Array<{ date: string; label: string; created: number; completed: number; events: number }> = [];
  const now = new Date();

  const tasks = db
    .prepare('SELECT created_at, completed_at, status FROM tasks WHERE user_id = ?')
    .all(userId) as Array<{ created_at: string; completed_at: string | null; status: string }>;

  const events = db
    .prepare('SELECT start_time FROM calendar_events WHERE user_id = ?')
    .all(userId) as Array<{ start_time: string }>;

  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const datePrefix = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

    const created = tasks.filter((t) => t.created_at.slice(0, 10) === datePrefix).length;
    const completed = tasks.filter(
      (t) => t.status === 'Completed' && t.completed_at && t.completed_at.slice(0, 10) === datePrefix
    ).length;
    const dayEvents = events.filter((e) => e.start_time.slice(0, 10) === datePrefix).length;

    days.push({
      date: datePrefix,
      label,
      created,
      completed,
      events: dayEvents,
    });
  }

  return { days };
}

export function getMonthlyAnalytics(db: Database.Database, userId: number) {
  const weeks: Array<{ week: string; created: number; completed: number; events: number }> = [];
  const now = new Date();

  const tasks = db
    .prepare('SELECT created_at, completed_at, status FROM tasks WHERE user_id = ?')
    .all(userId) as Array<{ created_at: string; completed_at: string | null; status: string }>;

  const events = db
    .prepare('SELECT start_time FROM calendar_events WHERE user_id = ?')
    .all(userId) as Array<{ start_time: string }>;

  for (let w = 3; w >= 0; w--) {
    const endDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - w * 7 + 1));
    const startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (w + 1) * 7 + 1));

    const startIso = startDay.toISOString().slice(0, 10);
    const endIso = endDay.toISOString().slice(0, 10);

    const created = tasks.filter((t) => {
      const d = t.created_at.slice(0, 10);
      return d >= startIso && d < endIso;
    }).length;

    const completed = tasks.filter((t) => {
      if (t.status !== 'Completed' || !t.completed_at) return false;
      const d = t.completed_at.slice(0, 10);
      return d >= startIso && d < endIso;
    }).length;

    const weekEvents = events.filter((e) => {
      const d = e.start_time.slice(0, 10);
      return d >= startIso && d < endIso;
    }).length;

    weeks.push({
      week: `${startIso.slice(5)}`,
      created,
      completed,
      events: weekEvents,
    });
  }

  return { weeks };
}
