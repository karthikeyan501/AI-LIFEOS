import type Database from 'better-sqlite3';
import { Router } from 'express';
import {
  getPagination,
  isNonEmptyString,
  normalizeIsoDate,
  parsePositiveInt,
  sanitizeText,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../utils/validation.ts';

export function createTasksRouter(db: Database.Database) {
  const router = Router();

  router.get('/', (req, res) => {
    const userId = req.user!.id;
    const { limit, offset } = getPagination(req.query as Record<string, unknown>);
    const conditions = ['user_id = ?'];
    const params: unknown[] = [userId];

    if (typeof req.query.status === 'string' && TASK_STATUSES.includes(req.query.status as (typeof TASK_STATUSES)[number])) {
      conditions.push('status = ?');
      params.push(req.query.status);
    }
    if (typeof req.query.priority === 'string' && TASK_PRIORITIES.includes(req.query.priority as (typeof TASK_PRIORITIES)[number])) {
      conditions.push('priority = ?');
      params.push(req.query.priority);
    }
    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      conditions.push('category = ?');
      params.push(req.query.category.trim());
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const like = `%${req.query.search.trim()}%`;
      conditions.push('(title LIKE ? OR description LIKE ? OR category LIKE ?)');
      params.push(like, like, like);
    }

    let orderBy = 'created_at DESC';
    if (req.query.sort === 'due_date') {
      orderBy = 'CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC';
    } else if (req.query.sort === 'priority') {
      orderBy =
        "CASE priority WHEN 'Urgent' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END, created_at DESC";
    }

    const tasks = db
      .prepare(
        `SELECT * FROM tasks WHERE ${conditions.join(' AND ')} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    const totalRow = db
      .prepare(`SELECT COUNT(*) AS count FROM tasks WHERE ${conditions.join(' AND ')}`)
      .get(...params) as { count: number };

    res.json({ tasks, total: totalRow.count });
  });

  router.post('/', (req, res) => {
    const userId = req.user!.id;
    const { title, description, priority, status, category, due_date } = req.body || {};

    if (!isNonEmptyString(title, 200)) {
      res.status(400).json({ error: 'Task title is required (max 200 characters).' });
      return;
    }

    const validPriority = TASK_PRIORITIES.includes(priority) ? priority : 'Medium';
    const validStatus = TASK_STATUSES.includes(status) ? status : 'Pending';
    const validCategory = sanitizeText(category, 60) || 'General';
    const validDesc = sanitizeText(description, 2000);
    const validDue = normalizeIsoDate(due_date);

    if (due_date !== undefined && due_date !== null && due_date !== '' && !validDue) {
      res.status(400).json({ error: 'Invalid due_date format.' });
      return;
    }

    const now = new Date().toISOString();
    const completedAt = validStatus === 'Completed' ? now : null;

    const info = db
      .prepare(
        `INSERT INTO tasks (user_id, title, description, priority, status, category, due_date, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, title.trim(), validDesc, validPriority, validStatus, validCategory, validDue, completedAt, now, now);

    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(info.lastInsertRowid, userId);
    res.status(201).json({ task });
  });

  router.get('/:id', (req, res) => {
    const taskId = parsePositiveInt(req.params.id);
    if (!taskId) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, req.user!.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task });
  });

  router.put('/:id', (req, res) => {
    const userId = req.user!.id;
    const taskId = parsePositiveInt(req.params.id);
    if (!taskId) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const body = req.body || {};
    const title = body.title !== undefined ? (isNonEmptyString(body.title, 200) ? body.title.trim() : null) : (existing.title as string);
    if (title === null) {
      res.status(400).json({ error: 'Task title cannot be empty.' });
      return;
    }

    const description = body.description !== undefined ? sanitizeText(body.description, 2000) : (existing.description as string);
    const priority =
      body.priority !== undefined
        ? TASK_PRIORITIES.includes(body.priority)
          ? body.priority
          : null
        : (existing.priority as string);
    if (priority === null) {
      res.status(400).json({ error: 'Invalid priority value.' });
      return;
    }

    const status =
      body.status !== undefined
        ? TASK_STATUSES.includes(body.status)
          ? body.status
          : null
        : (existing.status as string);
    if (status === null) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const category = body.category !== undefined ? sanitizeText(body.category, 60) || 'General' : (existing.category as string);
    const dueDate = body.due_date !== undefined ? normalizeIsoDate(body.due_date) : (existing.due_date as string | null);

    const now = new Date().toISOString();
    const completedAt =
      status === 'Completed' ? ((existing.completed_at as string | null) || now) : null;

    db.prepare(
      `UPDATE tasks SET title = ?, description = ?, priority = ?, status = ?, category = ?, due_date = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(title, description, priority, status, category, dueDate, completedAt, now, taskId, userId);

    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
    res.json({ task });
  });

  router.delete('/:id', (req, res) => {
    const taskId = parsePositiveInt(req.params.id);
    if (!taskId) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const result = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(taskId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ deleted: true, id: taskId });
  });

  return router;
}
