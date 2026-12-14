import type Database from 'better-sqlite3';
import crypto from 'crypto';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { formatGeminiError, type GeminiClientInterface } from '../services/gemini.ts';
import { ingestDocument, retrieveRelevantChunks, validateUploadedFile } from '../services/rag.ts';
import { resolveConfinedPath } from '../utils/auth.ts';
import { isNonEmptyString, parsePositiveInt } from '../utils/validation.ts';

export function createDocumentsRouter(
  db: Database.Database,
  uploadDir: string,
  gemini: GeminiClientInterface
) {
  const router = Router();
  fs.mkdirSync(uploadDir, { recursive: true });

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const safeExt = ext === '.pdf' || ext === '.txt' ? ext : '.bin';
        cb(null, `${Date.now()}_${crypto.randomUUID()}${safeExt}`);
      },
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
  });

  router.post('/upload', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file provided.' });
      return;
    }

    const validation = validateUploadedFile({
      originalname: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
    });

    if (!validation.ok) {
      try {
        const target = resolveConfinedPath(uploadDir, file.filename);
        if (fs.existsSync(target)) fs.unlinkSync(target);
      } catch {
        // ignore cleanup failure
      }
      res.status(400).json({ error: validation.error });
      return;
    }

    const doc = await ingestDocument({
      db,
      uploadDir,
      userId: req.user!.id,
      storedFilename: file.filename,
      originalName: file.originalname,
      mimeType: file.mimetype || (validation.ext === '.pdf' ? 'application/pdf' : 'text/plain'),
      sizeBytes: file.size,
      ext: validation.ext,
      gemini,
    });

    res.status(201).json({ document: doc });
  });

  router.get('/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Search query (q) is required.' });
      return;
    }
    const docId = parsePositiveInt(req.query.document_id) || undefined;
    const chunks = await retrieveRelevantChunks({
      db,
      userId: req.user!.id,
      query: q,
      documentId: docId,
      topK: 6,
      gemini,
    });
    res.json({ results: chunks });
  });

  router.get('/', (req, res) => {
    const docs = db
      .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id);
    res.json({ documents: docs });
  });

  router.get('/:id', (req, res) => {
    const docId = parsePositiveInt(req.params.id);
    if (!docId) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const doc = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, req.user!.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const chunks = db
      .prepare('SELECT id, chunk_index, content FROM document_chunks WHERE document_id = ? AND user_id = ? ORDER BY chunk_index ASC')
      .all(docId, req.user!.id);
    res.json({ document: doc, chunks });
  });

  router.post('/:id/summarize', async (req, res) => {
    const userId = req.user!.id;
    const docId = parsePositiveInt(req.params.id);
    if (!docId) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const doc = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId) as
      | { id: number; original_name: string; summary: string }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const chunks = db
      .prepare('SELECT content FROM document_chunks WHERE document_id = ? AND user_id = ? ORDER BY chunk_index ASC LIMIT 12')
      .all(docId, userId) as Array<{ content: string }>;

    if (chunks.length === 0) {
      res.status(400).json({ error: 'Document has no extracted text chunks to summarize.' });
      return;
    }

    try {
      const summary = await gemini.generateText({
        systemInstruction: 'Provide a clear, structured summary in 3-5 bullet points based strictly on the document text.',
        prompt: `Document "${doc.original_name}":\n\n${chunks.map((c) => c.content).join('\n\n').slice(0, 12000)}`,
      });
      db.prepare('UPDATE documents SET summary = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        summary,
        new Date().toISOString(),
        docId,
        userId
      );
      const updated = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId);
      res.json({ document: updated, summary });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  router.post('/:id/ask', async (req, res) => {
    const userId = req.user!.id;
    const docId = parsePositiveInt(req.params.id);
    if (!docId) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const question = req.body?.question;
    if (!isNonEmptyString(question, 1000)) {
      res.status(400).json({ error: 'A question is required.' });
      return;
    }

    const doc = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId) as
      | { id: number; original_name: string }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const retrieved = await retrieveRelevantChunks({
      db,
      userId,
      query: question.trim(),
      documentId: docId,
      topK: 5,
      gemini,
    });

    if (retrieved.length === 0) {
      res.json({
        answer: 'No text chunks were extracted from this document to answer your question.',
        sources: [],
      });
      return;
    }

    const contextBlock = retrieved
      .map((c) => `[Chunk #${c.chunk_index + 1}]:\n${c.content}`)
      .join('\n\n');

    try {
      const answer = await gemini.generateText({
        systemInstruction:
          'Answer the user question strictly using the provided document excerpts. Cite relevant chunk numbers (e.g., Chunk #1). If the answer is not in the excerpts, state that clearly.',
        prompt: `Document: ${doc.original_name}\n\nExcerpts:\n${contextBlock}\n\nQuestion: ${question.trim()}`,
      });
      res.json({ answer, sources: retrieved });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, sources: retrieved });
    }
  });

  router.delete('/:id', (req, res) => {
    const userId = req.user!.id;
    const docId = parsePositiveInt(req.params.id);
    if (!docId) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }

    const doc = db
      .prepare('SELECT id, filename FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as { id: number; filename: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(docId, userId);

    try {
      const target = resolveConfinedPath(uploadDir, doc.filename);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {
      // ignore disk cleanup error
    }

    res.json({ deleted: true, id: docId });
  });

  return router;
}
