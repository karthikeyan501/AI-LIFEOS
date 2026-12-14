import type Database from 'better-sqlite3';

export function computeNextRunAt(currentIso: string, recurrence: string): string | null {
  if (recurrence === 'none') return null;
  const dt = new Date(currentIso);
  if (Number.isNaN(dt.getTime())) return null;
  if (recurrence === 'daily') {
    dt.setUTCDate(dt.getUTCDate() + 1);
  } else if (recurrence === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (recurrence === 'monthly') {
    dt.setUTCMonth(dt.getUTCMonth() + 1);
  } else {
    return null;
  }
  return dt.toISOString();
}

export class ReminderScheduler {
  private db: Database.Database;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(db: Database.Database) {
    this.db = db;
  }

  start(intervalMs = 15000) {
    if (this.timer) return;
    this.restorePendingSchedules();
    this.tick();
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  restorePendingSchedules() {
    const missingNext = this.db
      .prepare(`SELECT id, remind_at FROM reminders WHERE is_completed = 0 AND next_run_at IS NULL`)
      .all() as Array<{ id: number; remind_at: string }>;

    const updateStmt = this.db.prepare(`UPDATE reminders SET next_run_at = ? WHERE id = ?`);
    const tx = this.db.transaction(() => {
      for (const row of missingNext) {
        updateStmt.run(row.remind_at, row.id);
      }
    });
    tx();
  }

  tick(nowDate: Date = new Date()): number {
    if (this.running) return 0;
    this.running = true;
    let triggeredCount = 0;

    try {
      const nowIso = nowDate.toISOString();
      const dueReminders = this.db
        .prepare(
          `SELECT r.*, COALESCE(us.notifications_enabled, 1) AS notifications_enabled
           FROM reminders r
           LEFT JOIN user_settings us ON us.user_id = r.user_id
           WHERE r.is_completed = 0 AND r.next_run_at IS NOT NULL AND r.next_run_at <= ?`
        )
        .all(nowIso) as Array<{
          id: number;
          user_id: number;
          title: string;
          description: string;
          remind_at: string;
          recurrence: string;
          last_triggered_at: string | null;
          next_run_at: string;
          notifications_enabled: number;
        }>;

      const updateReminder = this.db.prepare(
        `UPDATE reminders
         SET last_triggered_at = ?, next_run_at = ?, remind_at = ?, is_completed = ?, updated_at = ?
         WHERE id = ? AND (last_triggered_at IS NULL OR last_triggered_at != ?)`
      );

      const insertNotif = this.db.prepare(
        `INSERT INTO notifications (user_id, reminder_id, title, message, is_read, created_at)
         VALUES (?, ?, ?, ?, 0, ?)`
      );

      const tx = this.db.transaction(() => {
        for (const rem of dueReminders) {
          let nextRun = computeNextRunAt(rem.next_run_at, rem.recurrence);
          while (nextRun && nextRun <= nowIso) {
            nextRun = computeNextRunAt(nextRun, rem.recurrence);
          }

          const markDone = rem.recurrence === 'none' ? 1 : 0;
          const nextRemindAt = nextRun ?? rem.remind_at;
          const result = updateReminder.run(
            nowIso,
            nextRun,
            nextRemindAt,
            markDone,
            nowIso,
            rem.id,
            nowIso
          );

          if (result.changes > 0) {
            triggeredCount++;
            if (rem.notifications_enabled === 1) {
              insertNotif.run(
                rem.user_id,
                rem.id,
                `Reminder: ${rem.title}`,
                rem.description || `Scheduled for ${new Date(rem.next_run_at).toLocaleString()}`,
                nowIso
              );
            }
          }
        }

        // Also check upcoming calendar event reminders
        const upcomingEvents = this.db
          .prepare(
            `SELECT ce.id, ce.user_id, ce.title, ce.start_time, ce.reminder_minutes,
                    COALESCE(us.notifications_enabled, 1) AS notifications_enabled
             FROM calendar_events ce
             LEFT JOIN user_settings us ON us.user_id = ce.user_id
             WHERE ce.reminder_minutes > 0 AND ce.start_time >= ?`
          )
          .all(nowIso) as Array<{
            id: number;
            user_id: number;
            title: string;
            start_time: string;
            reminder_minutes: number;
            notifications_enabled: number;
          }>;

        for (const ev of upcomingEvents) {
          if (ev.notifications_enabled !== 1) continue;
          const startMs = new Date(ev.start_time).getTime();
          const leadMs = ev.reminder_minutes * 60 * 1000;
          if (nowDate.getTime() >= startMs - leadMs && nowDate.getTime() <= startMs) {
            const notifTitle = `Upcoming Event: ${ev.title}`;
            const existing = this.db
              .prepare(
                `SELECT id FROM notifications WHERE user_id = ? AND title = ? AND created_at >= ?`
              )
              .get(ev.user_id, notifTitle, new Date(startMs - leadMs - 60000).toISOString());

            if (!existing) {
              insertNotif.run(
                ev.user_id,
                null,
                notifTitle,
                `Starts at ${new Date(ev.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
                nowIso
              );
              triggeredCount++;
            }
          }
        }
      });

      tx();
      return triggeredCount;
    } finally {
      this.running = false;
    }
  }
}
