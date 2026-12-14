import type Database from 'better-sqlite3';
import { Router } from 'express';
import { isNonEmptyString, parsePositiveInt, sanitizeText } from '../utils/validation.ts';

export function createMemoryRouter(db: Database.Database) {
  const router = Router();

  router.get('/', (req, res) => {
    const userId = req.user!.id;
    const conditions = ['user_id = ?'];
    const params: unknown[] = [userId];

    if (req.query.approved === 'true') {
      conditions.push('is_approved = 1');
    } else if (req.query.approved === 'false') {
      conditions.push('is_approved = 0');
    }
    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      conditions.push('category = ?');
      params.push(req.query.category.trim());
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const like = `%${req.query.q.trim()}%`;
      conditions.push('(content LIKE ? OR category LIKE ?)');
      params.push(like, like);
    }

    const memories = db
      .prepare(`SELECT * FROM personal_memories WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC`)
      .all(...params);

    res.json({ memories });
  });

  router.post('/', (req, res) => {
    const userId = req.user!.id;
    const body = req.body || {};

    if (!isNonEmptyString(body.content, 2000)) {
      res.status(400).json({ error: 'Memory content is required.' });
      return;
    }

    const category = sanitizeText(body.category, 60) || 'Context';
    const source = body.source === 'ai' ? 'ai' : 'user';
    const isApproved = body.is_approved === false ? 0 : 1;
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO personal_memories (user_id, content, category, source, is_approved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, body.content.trim(), category, source, isApproved, now, now);

    const memory = db
      .prepare('SELECT * FROM personal_memories WHERE id = ? AND user_id = ?')
      .get(info.lastInsertRowid, userId);

    res.status(201).json({ memory });
  });

  router.put('/:id', (req, res) => {
    const userId = req.user!.id;
    const memId = parsePositiveInt(req.params.id);
    if (!memId) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM personal_memories WHERE id = ? AND user_id = ?')
      .get(memId, userId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }

    const body = req.body || {};
    const content =
      body.content !== undefined
        ? isNonEmptyString(body.content, 2000)
          ? body.content.trim()
          : null
        : (existing.content as string);
    if (content === null) {
      res.status(400).json({ error: 'Memory content cannot be empty.' });
      return;
    }

    const category =
      body.category !== undefined ? sanitizeText(body.category, 60) || 'Context' : (existing.category as string);
    const isApproved =
      body.is_approved !== undefined ? (body.is_approved ? 1 : 0) : (existing.is_approved as number);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE personal_memories SET content = ?, category = ?, is_approved = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(content, category, isApproved, now, memId, userId);

    const memory = db.prepare('SELECT * FROM personal_memories WHERE id = ? AND user_id = ?').get(memId, userId);
    res.json({ memory });
  });

  router.post('/:id/approve', (req, res) => {
    const userId = req.user!.id;
    const memId = parsePositiveInt(req.params.id);
    if (!memId) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }
    const result = db
      .prepare('UPDATE personal_memories SET is_approved = 1, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(new Date().toISOString(), memId, userId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    const memory = db.prepare('SELECT * FROM personal_memories WHERE id = ? AND user_id = ?').get(memId, userId);
    res.json({ memory });
  });

  router.delete('/:id', (req, res) => {
    const memId = parsePositiveInt(req.params.id);
    if (!memId) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }
    const result = db
      .prepare('DELETE FROM personal_memories WHERE id = ? AND user_id = ?')
      .run(memId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ deleted: true, id: memId });
  });

  return router;
}
