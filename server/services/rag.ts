import type Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { extractText } from 'unpdf';
import { resolveConfinedPath } from '../utils/auth.ts';
import type { GeminiClientInterface } from './gemini.ts';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 150;

export function validateUploadedFile(file: {
  originalname: string;
  mimetype: string;
  size: number;
}): { ok: true; ext: '.pdf' | '.txt' } | { ok: false; error: string } {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== '.pdf' && ext !== '.txt') {
    return { ok: false, error: 'Unsupported file format. Only PDF and TXT files are allowed.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, error: 'File exceeds the 10 MB upload limit.' };
  }
  return { ok: true, ext };
}

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkText(text: string, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  if (!text) return [];
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const lastPeriod = text.lastIndexOf('.', end);
      const lastNewline = text.lastIndexOf('\n', end);
      const breakPoint = Math.max(lastPeriod, lastNewline);
      if (breakPoint > start + chunkSize * 0.5) {
        end = breakPoint + 1;
      }
    }
    const piece = text.slice(start, end).trim();
    if (piece.length > 0) {
      chunks.push(piece);
    }
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

export async function extractDocumentText(filePath: string, ext: '.pdf' | '.txt'): Promise<string> {
  if (ext === '.txt') {
    const content = fs.readFileSync(filePath, 'utf8');
    return cleanExtractedText(content);
  }

  const buffer = fs.readFileSync(filePath);
  const result = await extractText(new Uint8Array(buffer), { mergePages: true });
  const text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
  return cleanExtractedText(text);
}

export async function ingestDocument(params: {
  db: Database.Database;
  uploadDir: string;
  userId: number;
  storedFilename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  ext: '.pdf' | '.txt';
  gemini: GeminiClientInterface;
}) {
  const { db, uploadDir, userId, storedFilename, originalName, mimeType, sizeBytes, ext, gemini } = params;
  const now = new Date().toISOString();
  const confinedPath = resolveConfinedPath(uploadDir, storedFilename);

  const insertDoc = db
    .prepare(
      `INSERT INTO documents (user_id, filename, original_name, mime_type, size_bytes, status, summary, chunk_count, extracted_chars, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'processing', '', 0, 0, '', ?, ?)`
    )
    .run(userId, storedFilename, originalName, mimeType, sizeBytes, now, now);

  const docId = Number(insertDoc.lastInsertRowid);

  try {
    const extracted = await extractDocumentText(confinedPath, ext);
    if (!extracted || extracted.length < 10) {
      db.prepare(
        `UPDATE documents SET status = 'empty_text', error_message = ?, updated_at = ? WHERE id = ? AND user_id = ?`
      ).run(
        'No selectable text found. If this is a scanned PDF, please upload a text-searchable PDF or TXT file.',
        new Date().toISOString(),
        docId,
        userId
      );
      return db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId);
    }

    const chunks = chunkText(extracted);
    const insertChunk = db.prepare(
      `INSERT INTO document_chunks (document_id, user_id, chunk_index, content, embedding_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const embeddings: Array<number[] | null> = [];
    for (const chunk of chunks) {
      const vec = gemini.isConfigured() ? await gemini.embedText(chunk) : null;
      embeddings.push(vec);
    }

    const chunkTx = db.transaction(() => {
      chunks.forEach((chunk, idx) => {
        const vec = embeddings[idx];
        insertChunk.run(
          docId,
          userId,
          idx,
          chunk,
          vec ? JSON.stringify(vec) : null,
          new Date().toISOString()
        );
      });
    });
    chunkTx();

    let summary = '';
    if (gemini.isConfigured()) {
      try {
        summary = await gemini.generateText({
          systemInstruction:
            'Summarize the uploaded document concisely in 3-5 bullet points capturing key themes, facts, and takeaways.',
          prompt: `Document "${originalName}":\n\n${extracted.slice(0, 12000)}`,
        });
      } catch {
        summary = '';
      }
    }

    db.prepare(
      `UPDATE documents SET status = 'ready', summary = ?, chunk_count = ?, extracted_chars = ?, updated_at = ? WHERE id = ? AND user_id = ?`
    ).run(summary, chunks.length, extracted.length, new Date().toISOString(), docId, userId);

    return db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse document.';
    db.prepare(
      `UPDATE documents SET status = 'error', error_message = ?, updated_at = ? WHERE id = ? AND user_id = ?`
    ).run(message.slice(0, 500), new Date().toISOString(), docId, userId);
    return db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(docId, userId);
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

function keywordScore(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  if (terms.length === 0) return 0;
  const hay = text.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (hay.includes(term)) {
      score += 1;
    }
  }
  return score / terms.length;
}

export interface RetrievedChunk {
  id: number;
  document_id: number;
  document_name: string;
  chunk_index: number;
  content: string;
  score: number;
}

export async function retrieveRelevantChunks(params: {
  db: Database.Database;
  userId: number;
  query: string;
  documentId?: number;
  topK?: number;
  gemini?: GeminiClientInterface;
}): Promise<RetrievedChunk[]> {
  const { db, userId, query, documentId, topK = 5, gemini } = params;

  const rows = (
    documentId
      ? db
          .prepare(
            `SELECT dc.id, dc.document_id, d.original_name AS document_name, dc.chunk_index, dc.content, dc.embedding_json
             FROM document_chunks dc
             JOIN documents d ON d.id = dc.document_id
             WHERE dc.user_id = ? AND dc.document_id = ? AND d.user_id = ?`
          )
          .all(userId, documentId, userId)
      : db
          .prepare(
            `SELECT dc.id, dc.document_id, d.original_name AS document_name, dc.chunk_index, dc.content, dc.embedding_json
             FROM document_chunks dc
             JOIN documents d ON d.id = dc.document_id
             WHERE dc.user_id = ? AND d.user_id = ?`
          )
          .all(userId, userId)
  ) as Array<{
    id: number;
    document_id: number;
    document_name: string;
    chunk_index: number;
    content: string;
    embedding_json: string | null;
  }>;

  if (rows.length === 0) return [];

  const queryVec = gemini && gemini.isConfigured() ? await gemini.embedText(query) : null;

  const scored = rows.map((row) => {
    let score = keywordScore(query, row.content);
    if (queryVec && row.embedding_json) {
      try {
        const chunkVec = JSON.parse(row.embedding_json) as number[];
        const sim = cosineSimilarity(queryVec, chunkVec);
        score = sim * 0.8 + score * 0.2;
      } catch {
        // ignore invalid embedding json
      }
    }
    return {
      id: row.id,
      document_id: row.document_id,
      document_name: row.document_name,
      chunk_index: row.chunk_index,
      content: row.content,
      score: Number(score.toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}
