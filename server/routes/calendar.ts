import type Database from 'better-sqlite3';
import { Router } from 'express';
import { isNonEmptyString, normalizeIsoDate, parsePositiveInt, sanitizeText } from '../utils/validation.ts';

export function createCalendarRouter(db: Database.Database) {
  const router = Router();

  router.get('/events', (req, res) => {
    const userId = req.user!.id;
    const conditions = ['user_id = ?'];
    const params: unknown[] = [userId];

    const start = normalizeIsoDate(req.query.start);
    const end = normalizeIsoDate(req.query.end);
    if (start) {
      conditions.push('end_time >= ?');
      params.push(start);
    }
    if (end) {
      conditions.push('start_time <= ?');
      params.push(end);
    }

    const events = db
      .prepare(`SELECT * FROM calendar_events WHERE ${conditions.join(' AND ')} ORDER BY start_time ASC`)
      .all(...params);

    res.json({ events });
  });

  router.post('/events', (req, res) => {
    const userId = req.user!.id;
    const body = req.body || {};

    if (!isNonEmptyString(body.title, 200)) {
      res.status(400).json({ error: 'Event title is required.' });
      return;
    }

    const startTime = normalizeIsoDate(body.start_time);
    const endTime = normalizeIsoDate(body.end_time);
    if (!startTime || !endTime || endTime <= startTime) {
      res.status(400).json({ error: 'Valid start_time and end_time (with end_time after start_time) are required.' });
      return;
    }

    const conflicts = db
      .prepare(
        `SELECT id, title, start_time, end_time FROM calendar_events
         WHERE user_id = ? AND start_time < ? AND end_time > ?`
      )
      .all(userId, endTime, startTime);

    if (conflicts.length > 0 && body.reject_conflicts === true) {
      res.status(409).json({
        error: 'Schedule conflict detected with an existing event.',
        conflicts,
      });
      return;
    }

    const category = sanitizeText(body.category, 60) || 'Work';
    const description = sanitizeText(body.description, 2000);
    const reminderMinutes =
      typeof body.reminder_minutes === 'number' && body.reminder_minutes >= 0
        ? Math.min(Math.floor(body.reminder_minutes), 1440)
        : 15;
    const allDay = body.all_day ? 1 : 0;
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO calendar_events (user_id, title, description, category, start_time, end_time, reminder_minutes, all_day, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, body.title.trim(), description, category, startTime, endTime, reminderMinutes, allDay, now, now);

    const event = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(info.lastInsertRowid, userId);

    res.status(201).json({ event, conflicts });
  });

  router.put('/events/:id', (req, res) => {
    const userId = req.user!.id;
    const eventId = parsePositiveInt(req.params.id);
    if (!eventId) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(eventId, userId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Calendar event not found.' });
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
      res.status(400).json({ error: 'Event title cannot be empty.' });
      return;
    }

    const startTime = body.start_time !== undefined ? normalizeIsoDate(body.start_time) : (existing.start_time as string);
    const endTime = body.end_time !== undefined ? normalizeIsoDate(body.end_time) : (existing.end_time as string);
    if (!startTime || !endTime || endTime <= startTime) {
      res.status(400).json({ error: 'end_time must be after start_time.' });
      return;
    }

    const conflicts = db
      .prepare(
        `SELECT id, title, start_time, end_time FROM calendar_events
         WHERE user_id = ? AND id != ? AND start_time < ? AND end_time > ?`
      )
      .all(userId, eventId, endTime, startTime);

    if (conflicts.length > 0 && body.reject_conflicts === true) {
      res.status(409).json({
        error: 'Schedule conflict detected with an existing event.',
        conflicts,
      });
      return;
    }

    const category =
      body.category !== undefined ? sanitizeText(body.category, 60) || 'Work' : (existing.category as string);
    const description =
      body.description !== undefined ? sanitizeText(body.description, 2000) : (existing.description as string);
    const reminderMinutes =
      typeof body.reminder_minutes === 'number' && body.reminder_minutes >= 0
        ? Math.min(Math.floor(body.reminder_minutes), 1440)
        : (existing.reminder_minutes as number);
    const allDay = body.all_day !== undefined ? (body.all_day ? 1 : 0) : (existing.all_day as number);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE calendar_events SET title = ?, description = ?, category = ?, start_time = ?, end_time = ?, reminder_minutes = ?, all_day = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(title, description, category, startTime, endTime, reminderMinutes, allDay, now, eventId, userId);

    const event = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(eventId, userId);

    res.json({ event, conflicts });
  });

  router.delete('/events/:id', (req, res) => {
    const eventId = parsePositiveInt(req.params.id);
    if (!eventId) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }
    const result = db
      .prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?')
      .run(eventId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Calendar event not found.' });
      return;
    }
    res.json({ deleted: true, id: eventId });
  });

  return router;
}
