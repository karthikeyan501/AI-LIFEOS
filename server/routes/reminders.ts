import type Database from 'better-sqlite3';
import { Router } from 'express';
import {
  isNonEmptyString,
  normalizeIsoDate,
  parsePositiveInt,
  RECURRENCE_OPTIONS,
  sanitizeText,
} from '../utils/validation.ts';

export function createRemindersRouter(db: Database.Database) {
  const router = Router();

  router.get('/notifications/list', (req, res) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(req.user!.id);
    res.json({ notifications });
  });

  router.post('/notifications/:id/read', (req, res) => {
    const notifId = parsePositiveInt(req.params.id);
    if (!notifId) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(notifId, req.user!.id);
    res.json({ ok: true });
  });

  router.get('/', (req, res) => {
    const userId = req.user!.id;
    const includeCompleted = req.query.include_completed !== 'false';
    const reminders = includeCompleted
      ? db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY is_completed ASC, remind_at ASC').all(userId)
      : db
          .prepare('SELECT * FROM reminders WHERE user_id = ? AND is_completed = 0 ORDER BY remind_at ASC')
          .all(userId);
    res.json({ reminders });
  });

  router.post('/', (req, res) => {
    const userId = req.user!.id;
    const body = req.body || {};

    if (!isNonEmptyString(body.title, 200)) {
      res.status(400).json({ error: 'Reminder title is required.' });
      return;
    }

    const remindAt = normalizeIsoDate(body.remind_at);
    if (!remindAt) {
      res.status(400).json({ error: 'Valid remind_at ISO timestamp is required.' });
      return;
    }

    const recurrence = RECURRENCE_OPTIONS.includes(body.recurrence) ? body.recurrence : 'none';
    const description = sanitizeText(body.description, 1000);
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO reminders (user_id, title, description, remind_at, recurrence, is_completed, next_run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(userId, body.title.trim(), description, remindAt, recurrence, remindAt, now, now);

    const reminder = db
      .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .get(info.lastInsertRowid, userId);

    res.status(201).json({ reminder });
  });

  router.put('/:id', (req, res) => {
    const userId = req.user!.id;
    const remId = parsePositiveInt(req.params.id);
    if (!remId) {
      res.status(400).json({ error: 'Invalid reminder ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').get(remId, userId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    const body = req.body || {};
    const title =
      body.title !== undefined
        ? isNonEmptyString(body.title, 200)
          ? body.title.trim()
          : null
        : (existing.title as string);
    if (title === null) {
      res.status(400).json({ error: 'Reminder title cannot be empty.' });
      return;
    }

    const description =
      body.description !== undefined ? sanitizeText(body.description, 1000) : (existing.description as string);
    const remindAt =
      body.remind_at !== undefined ? normalizeIsoDate(body.remind_at) : (existing.remind_at as string);
    if (!remindAt) {
      res.status(400).json({ error: 'Invalid remind_at timestamp.' });
      return;
    }

    const recurrence =
      body.recurrence !== undefined
        ? RECURRENCE_OPTIONS.includes(body.recurrence)
          ? body.recurrence
          : (existing.recurrence as string)
        : (existing.recurrence as string);
    const isCompleted =
      body.is_completed !== undefined ? (body.is_completed ? 1 : 0) : (existing.is_completed as number);

    const nextRunAt = isCompleted ? null : body.remind_at !== undefined ? remindAt : (existing.next_run_at as string | null) || remindAt;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE reminders SET title = ?, description = ?, remind_at = ?, recurrence = ?, is_completed = ?, next_run_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(title, description, remindAt, recurrence, isCompleted, nextRunAt, now, remId, userId);

    const reminder = db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').get(remId, userId);
    res.json({ reminder });
  });

  router.delete('/:id', (req, res) => {
    const remId = parsePositiveInt(req.params.id);
    if (!remId) {
      res.status(400).json({ error: 'Invalid reminder ID.' });
      return;
    }
    const result = db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').run(remId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    res.json({ deleted: true, id: remId });
  });

  return router;
}
