import type Database from 'better-sqlite3';
import { Router } from 'express';
import { formatGeminiError, type GeminiClientInterface } from '../services/gemini.ts';
import { isNonEmptyString, parsePositiveInt, sanitizeText } from '../utils/validation.ts';

export function createNotesRouter(db: Database.Database, gemini: GeminiClientInterface) {
  const router = Router();

  router.get('/search', (req, res) => {
    const userId = req.user!.id;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      const notes = db
        .prepare('SELECT * FROM notes WHERE user_id = ? AND is_archived = 0 ORDER BY is_pinned DESC, updated_at DESC')
        .all(userId);
      res.json({ notes });
      return;
    }
    const like = `%${q}%`;
    const notes = db
      .prepare(
        `SELECT * FROM notes WHERE user_id = ? AND (title LIKE ? OR content LIKE ? OR category LIKE ?)
         ORDER BY is_pinned DESC, updated_at DESC`
      )
      .all(userId, like, like, like);
    res.json({ notes });
  });

  router.get('/', (req, res) => {
    const userId = req.user!.id;
    const conditions = ['user_id = ?'];
    const params: unknown[] = [userId];

    if (req.query.archived === 'true') {
      conditions.push('is_archived = 1');
    } else if (req.query.archived === 'false') {
      conditions.push('is_archived = 0');
    }
    if (req.query.pinned === 'true') {
      conditions.push('is_pinned = 1');
    }
    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      conditions.push('category = ?');
      params.push(req.query.category.trim());
    }

    const notes = db
      .prepare(
        `SELECT * FROM notes WHERE ${conditions.join(' AND ')} ORDER BY is_pinned DESC, updated_at DESC`
      )
      .all(...params);

    res.json({ notes });
  });

  router.post('/', (req, res) => {
    const userId = req.user!.id;
    const body = req.body || {};

    if (!isNonEmptyString(body.title, 200)) {
      res.status(400).json({ error: 'Note title is required.' });
      return;
    }

    const content = sanitizeText(body.content, 50000);
    const category = sanitizeText(body.category, 60) || 'General';
    const isPinned = body.is_pinned ? 1 : 0;
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO notes (user_id, title, content, category, is_pinned, is_archived, summary, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, '', ?, ?)`
      )
      .run(userId, body.title.trim(), content, category, isPinned, now, now);

    const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(info.lastInsertRowid, userId);
    res.status(201).json({ note });
  });

  router.put('/:id', (req, res) => {
    const userId = req.user!.id;
    const noteId = parsePositiveInt(req.params.id);
    if (!noteId) {
      res.status(400).json({ error: 'Invalid note ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Note not found.' });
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
      res.status(400).json({ error: 'Note title cannot be empty.' });
      return;
    }

    const content = body.content !== undefined ? sanitizeText(body.content, 50000) : (existing.content as string);
    const category =
      body.category !== undefined ? sanitizeText(body.category, 60) || 'General' : (existing.category as string);
    const isPinned = body.is_pinned !== undefined ? (body.is_pinned ? 1 : 0) : (existing.is_pinned as number);
    const isArchived = body.is_archived !== undefined ? (body.is_archived ? 1 : 0) : (existing.is_archived as number);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE notes SET title = ?, content = ?, category = ?, is_pinned = ?, is_archived = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(title, content, category, isPinned, isArchived, now, noteId, userId);

    const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId);
    res.json({ note });
  });

  router.post('/:id/summarize', async (req, res) => {
    const userId = req.user!.id;
    const noteId = parsePositiveInt(req.params.id);
    if (!noteId) {
      res.status(400).json({ error: 'Invalid note ID.' });
      return;
    }

    const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId) as
      | { id: number; title: string; content: string }
      | undefined;
    if (!note) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }

    if (!note.content.trim()) {
      res.status(400).json({ error: 'Note content is empty.' });
      return;
    }

    try {
      const summary = await gemini.generateText({
        systemInstruction: 'Summarize the following personal note in 2-4 concise bullet points.',
        prompt: `Title: ${note.title}\n\n${note.content}`,
      });
      const now = new Date().toISOString();
      db.prepare('UPDATE notes SET summary = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        summary,
        now,
        noteId,
        userId
      );
      const updated = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId);
      res.json({ note: updated, summary });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  router.delete('/:id', (req, res) => {
    const noteId = parsePositiveInt(req.params.id);
    if (!noteId) {
      res.status(400).json({ error: 'Invalid note ID.' });
      return;
    }
    const result = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(noteId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ deleted: true, id: noteId });
  });

  return router;
}
