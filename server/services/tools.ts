import { Type, type FunctionDeclaration } from '@google/genai';
import type Database from 'better-sqlite3';
import {
  isNonEmptyString,
  normalizeIsoDate,
  parsePositiveInt,
  RECURRENCE_OPTIONS,
  sanitizeText,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../utils/validation.ts';
import { getAnalyticsOverview, getWeeklyAnalytics } from './analytics.ts';
import { ALLOWED_TEXT_MODELS, type GeminiClientInterface } from './gemini.ts';
import { retrieveRelevantChunks } from './rag.ts';

export interface PendingConfirmation {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  description: string;
  kind: 'destructive' | 'memory_approval';
}

export interface ToolExecutionResult {
  ok: boolean;
  requiresConfirmation?: PendingConfirmation;
  data?: unknown;
  error?: string;
}

export const CONFIRMATION_REQUIRED_TOOLS = new Set([
  'delete_task',
  'delete_event',
  'delete_note',
  'delete_reminder',
  'create_memory',
]);

export const LIFEOS_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description: 'Create a new task for the authenticated user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short task title.' },
        description: { type: Type.STRING, description: 'Optional detailed task notes.' },
        priority: { type: Type.STRING, description: 'Low, Medium, High, or Urgent.' },
        category: { type: Type.STRING, description: 'Task category (e.g. Work, Study, Personal).' },
        due_date: { type: Type.STRING, description: 'Optional ISO-8601 due date/time.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List the user tasks filtered optionally by status or priority.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'Optional filter: Pending, In Progress, or Completed.' },
        priority: { type: Type.STRING, description: 'Optional filter: Low, Medium, High, or Urgent.' },
      },
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task owned by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        task_id: { type: Type.INTEGER, description: 'ID of the task to update.' },
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        priority: { type: Type.STRING, description: 'Low, Medium, High, or Urgent.' },
        status: { type: Type.STRING, description: 'Pending, In Progress, or Completed.' },
        category: { type: Type.STRING },
        due_date: { type: Type.STRING },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a specific task as Completed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        task_id: { type: Type.INTEGER, description: 'ID of the task to complete.' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task (requires explicit user confirmation before execution).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        task_id: { type: Type.INTEGER, description: 'ID of the task to delete.' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'create_event',
    description: 'Schedule a calendar event for the user with start and end ISO timestamps.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        category: { type: Type.STRING },
        start_time: { type: Type.STRING, description: 'ISO-8601 start timestamp.' },
        end_time: { type: Type.STRING, description: 'ISO-8601 end timestamp.' },
        reminder_minutes: { type: Type.INTEGER },
      },
      required: ['title', 'start_time', 'end_time'],
    },
  },
  {
    name: 'list_events',
    description: 'List upcoming or scheduled calendar events for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_after: { type: Type.STRING, description: 'Optional ISO start date filter.' },
        end_before: { type: Type.STRING, description: 'Optional ISO end date filter.' },
      },
    },
  },
  {
    name: 'delete_event',
    description: 'Delete a calendar event (requires explicit user confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        event_id: { type: Type.INTEGER },
      },
      required: ['event_id'],
    },
  },
  {
    name: 'create_note',
    description: 'Create a new smart note for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
        category: { type: Type.STRING },
        is_pinned: { type: Type.BOOLEAN },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'search_notes',
    description: 'Search user notes by keywords.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
      },
      required: ['query'],
    },
  },
  {
    name: 'delete_note',
    description: 'Delete a note (requires explicit user confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        note_id: { type: Type.INTEGER },
      },
      required: ['note_id'],
    },
  },
  {
    name: 'summarize_document',
    description: 'Summarize an uploaded user document by document ID or filename.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        document_id: { type: Type.INTEGER, description: 'Optional document ID.' },
        query: { type: Type.STRING, description: 'Optional filename or topic hint if document_id is omitted.' },
      },
    },
  },
  {
    name: 'search_documents',
    description: 'Search the user uploaded PDF/TXT documents using semantic RAG retrieval.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
        document_id: { type: Type.INTEGER },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_memory',
    description: 'Propose saving a personal memory/preference about the user (requires explicit user approval).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        content: { type: Type.STRING, description: 'The personal fact or preference to remember.' },
        category: { type: Type.STRING, description: 'Category such as Preferences, Work, Goals, Health, or Context.' },
      },
      required: ['content'],
    },
  },
  {
    name: 'retrieve_memory',
    description: 'Retrieve approved personal memories for the authenticated user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
      },
    },
  },
  {
    name: 'create_reminder',
    description: 'Create a timed or recurring reminder for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        remind_at: { type: Type.STRING, description: 'ISO-8601 timestamp when reminder should fire.' },
        recurrence: { type: Type.STRING, description: 'none, daily, weekly, or monthly.' },
      },
      required: ['title', 'remind_at'],
    },
  },
  {
    name: 'list_reminders',
    description: 'List upcoming or completed reminders for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        include_completed: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: 'delete_reminder',
    description: 'Delete a reminder (requires explicit user confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reminder_id: { type: Type.INTEGER },
      },
      required: ['reminder_id'],
    },
  },
  {
    name: 'get_analytics',
    description: 'Get real productivity analytics (task totals, completion rate, overdue tasks, weekly stats).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'update_settings',
    description: 'Update user preferences such as theme, notifications, or AI model.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        theme: { type: Type.STRING, description: 'dark or light' },
        notifications_enabled: { type: Type.BOOLEAN },
        ai_model: { type: Type.STRING },
        timezone: { type: Type.STRING },
      },
    },
  },
];

export async function executeTool(params: {
  db: Database.Database;
  userId: number;
  toolName: string;
  args: Record<string, unknown>;
  gemini: GeminiClientInterface;
  confirmed?: boolean;
}): Promise<ToolExecutionResult> {
  const { db, userId, toolName, args, gemini, confirmed = false } = params;
  const now = new Date().toISOString();

  // Enforce explicit confirmation for destructive actions and AI memory creation
  if (CONFIRMATION_REQUIRED_TOOLS.has(toolName) && !confirmed) {
    const confirmation = buildPendingConfirmation(db, userId, toolName, args);
    if ('error' in confirmation) {
      return { ok: false, error: confirmation.error };
    }
    return {
      ok: true,
      requiresConfirmation: confirmation,
      data: {
        status: 'confirmation_required',
        message: `Action paused awaiting explicit user confirmation: ${confirmation.description}`,
      },
    };
  }

  switch (toolName) {
    case 'create_task': {
      if (!isNonEmptyString(args.title, 200)) {
        return { ok: false, error: 'Task title is required and must be under 200 characters.' };
      }
      const priority = TASK_PRIORITIES.includes(args.priority as (typeof TASK_PRIORITIES)[number])
        ? (args.priority as string)
        : 'Medium';
      const category = sanitizeText(args.category, 60) || 'General';
      const description = sanitizeText(args.description, 2000);
      const dueDate = normalizeIsoDate(args.due_date);

      const res = db
        .prepare(
          `INSERT INTO tasks (user_id, title, description, priority, status, category, due_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'Pending', ?, ?, ?, ?)`
        )
        .run(userId, args.title.trim(), description, priority, category, dueDate, now, now);

      const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(res.lastInsertRowid, userId);
      return { ok: true, data: task };
    }

    case 'list_tasks': {
      const conditions = ['user_id = ?'];
      const values: unknown[] = [userId];
      if (args.status && TASK_STATUSES.includes(args.status as (typeof TASK_STATUSES)[number])) {
        conditions.push('status = ?');
        values.push(args.status);
      }
      if (args.priority && TASK_PRIORITIES.includes(args.priority as (typeof TASK_PRIORITIES)[number])) {
        conditions.push('priority = ?');
        values.push(args.priority);
      }
      const rows = db
        .prepare(`SELECT * FROM tasks WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT 50`)
        .all(...values);
      return { ok: true, data: rows };
    }

    case 'update_task': {
      const taskId = parsePositiveInt(args.task_id);
      if (!taskId) return { ok: false, error: 'Valid task_id is required.' };
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
        .get(taskId, userId) as Record<string, unknown> | undefined;
      if (!existing) return { ok: false, error: 'Task not found or access denied.' };

      const title = isNonEmptyString(args.title, 200) ? args.title.trim() : (existing.title as string);
      const description =
        args.description !== undefined ? sanitizeText(args.description, 2000) : (existing.description as string);
      const priority = TASK_PRIORITIES.includes(args.priority as (typeof TASK_PRIORITIES)[number])
        ? (args.priority as string)
        : (existing.priority as string);
      const status = TASK_STATUSES.includes(args.status as (typeof TASK_STATUSES)[number])
        ? (args.status as string)
        : (existing.status as string);
      const category =
        args.category !== undefined ? sanitizeText(args.category, 60) || 'General' : (existing.category as string);
      const dueDate = args.due_date !== undefined ? normalizeIsoDate(args.due_date) : (existing.due_date as string | null);
      const completedAt =
        status === 'Completed' ? ((existing.completed_at as string | null) || now) : null;

      db.prepare(
        `UPDATE tasks SET title = ?, description = ?, priority = ?, status = ?, category = ?, due_date = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(title, description, priority, status, category, dueDate, completedAt, now, taskId, userId);

      const updated = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
      return { ok: true, data: updated };
    }

    case 'complete_task': {
      const taskId = parsePositiveInt(args.task_id);
      if (!taskId) return { ok: false, error: 'Valid task_id is required.' };
      const res = db
        .prepare(
          `UPDATE tasks SET status = 'Completed', completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`
        )
        .run(now, now, taskId, userId);
      if (res.changes === 0) return { ok: false, error: 'Task not found or access denied.' };
      const updated = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId);
      return { ok: true, data: updated };
    }

    case 'delete_task': {
      const taskId = parsePositiveInt(args.task_id);
      if (!taskId) return { ok: false, error: 'Valid task_id is required.' };
      const res = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(taskId, userId);
      if (res.changes === 0) return { ok: false, error: 'Task not found or access denied.' };
      return { ok: true, data: { deleted_task_id: taskId } };
    }

    case 'create_event': {
      if (!isNonEmptyString(args.title, 200)) {
        return { ok: false, error: 'Event title is required.' };
      }
      const startTime = normalizeIsoDate(args.start_time);
      const endTime = normalizeIsoDate(args.end_time);
      if (!startTime || !endTime || endTime <= startTime) {
        return { ok: false, error: 'Valid start_time and end_time (with end_time after start_time) are required.' };
      }

      const conflicts = db
        .prepare(
          `SELECT id, title, start_time, end_time FROM calendar_events
           WHERE user_id = ? AND start_time < ? AND end_time > ?`
        )
        .all(userId, endTime, startTime);

      const category = sanitizeText(args.category, 60) || 'Work';
      const description = sanitizeText(args.description, 2000);
      const reminderMinutes =
        typeof args.reminder_minutes === 'number' && args.reminder_minutes >= 0
          ? Math.min(args.reminder_minutes, 1440)
          : 15;

      const res = db
        .prepare(
          `INSERT INTO calendar_events (user_id, title, description, category, start_time, end_time, reminder_minutes, all_day, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(userId, args.title.trim(), description, category, startTime, endTime, reminderMinutes, now, now);

      const event = db.prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?').get(res.lastInsertRowid, userId);
      return { ok: true, data: { event, conflicts } };
    }

    case 'list_events': {
      const conditions = ['user_id = ?'];
      const values: unknown[] = [userId];
      const startAfter = normalizeIsoDate(args.start_after);
      const endBefore = normalizeIsoDate(args.end_before);
      if (startAfter) {
        conditions.push('end_time >= ?');
        values.push(startAfter);
      }
      if (endBefore) {
        conditions.push('start_time <= ?');
        values.push(endBefore);
      }
      const events = db
        .prepare(`SELECT * FROM calendar_events WHERE ${conditions.join(' AND ')} ORDER BY start_time ASC LIMIT 50`)
        .all(...values);
      return { ok: true, data: events };
    }

    case 'delete_event': {
      const eventId = parsePositiveInt(args.event_id);
      if (!eventId) return { ok: false, error: 'Valid event_id is required.' };
      const res = db.prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?').run(eventId, userId);
      if (res.changes === 0) return { ok: false, error: 'Event not found or access denied.' };
      return { ok: true, data: { deleted_event_id: eventId } };
    }

    case 'create_note': {
      if (!isNonEmptyString(args.title, 200)) {
        return { ok: false, error: 'Note title is required.' };
      }
      const content = sanitizeText(args.content, 50000);
      const category = sanitizeText(args.category, 60) || 'General';
      const isPinned = args.is_pinned ? 1 : 0;

      const res = db
        .prepare(
          `INSERT INTO notes (user_id, title, content, category, is_pinned, is_archived, summary, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, '', ?, ?)`
        )
        .run(userId, args.title.trim(), content, category, isPinned, now, now);

      const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(res.lastInsertRowid, userId);
      return { ok: true, data: note };
    }

    case 'search_notes': {
      const query = sanitizeText(args.query, 200);
      if (!query) {
        const recent = db
          .prepare('SELECT * FROM notes WHERE user_id = ? AND is_archived = 0 ORDER BY updated_at DESC LIMIT 20')
          .all(userId);
        return { ok: true, data: recent };
      }
      const like = `%${query}%`;
      const rows = db
        .prepare(
          `SELECT * FROM notes WHERE user_id = ? AND (title LIKE ? OR content LIKE ? OR category LIKE ?) ORDER BY is_pinned DESC, updated_at DESC LIMIT 25`
        )
        .all(userId, like, like, like);
      return { ok: true, data: rows };
    }

    case 'delete_note': {
      const noteId = parsePositiveInt(args.note_id);
      if (!noteId) return { ok: false, error: 'Valid note_id is required.' };
      const res = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(noteId, userId);
      if (res.changes === 0) return { ok: false, error: 'Note not found or access denied.' };
      return { ok: true, data: { deleted_note_id: noteId } };
    }

    case 'summarize_document': {
      const docId = parsePositiveInt(args.document_id);
      let doc: { id: number; original_name: string; summary: string; status: string } | undefined;

      if (docId) {
        doc = db
          .prepare('SELECT id, original_name, summary, status FROM documents WHERE id = ? AND user_id = ?')
          .get(docId, userId) as typeof doc;
      } else {
        const hint = sanitizeText(args.query, 120);
        if (hint) {
          doc = db
            .prepare(
              'SELECT id, original_name, summary, status FROM documents WHERE user_id = ? AND original_name LIKE ? ORDER BY created_at DESC LIMIT 1'
            )
            .get(userId, `%${hint}%`) as typeof doc;
        }
        if (!doc) {
          doc = db
            .prepare('SELECT id, original_name, summary, status FROM documents WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
            .get(userId) as typeof doc;
        }
      }

      if (!doc) return { ok: false, error: 'No matching uploaded document found.' };
      if (doc.summary) {
        return { ok: true, data: { document_id: doc.id, name: doc.original_name, summary: doc.summary } };
      }

      const chunks = db
        .prepare('SELECT content FROM document_chunks WHERE document_id = ? AND user_id = ? ORDER BY chunk_index ASC LIMIT 12')
        .all(doc.id, userId) as Array<{ content: string }>;
      if (chunks.length === 0) {
        return { ok: false, error: `Document "${doc.original_name}" has no extracted text to summarize.` };
      }
      const joined = chunks.map((c) => c.content).join('\n\n').slice(0, 12000);
      if (gemini.isConfigured()) {
        const summary = await gemini.generateText({
          systemInstruction: 'Summarize the document clearly in 3-5 bullet points.',
          prompt: joined,
        });
        db.prepare('UPDATE documents SET summary = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
          summary,
          now,
          doc.id,
          userId
        );
        return { ok: true, data: { document_id: doc.id, name: doc.original_name, summary } };
      }
      return { ok: true, data: { document_id: doc.id, name: doc.original_name, excerpt: joined.slice(0, 800) } };
    }

    case 'search_documents': {
      if (!isNonEmptyString(args.query, 500)) {
        return { ok: false, error: 'Search query is required.' };
      }
      const docId = parsePositiveInt(args.document_id) || undefined;
      const chunks = await retrieveRelevantChunks({
        db,
        userId,
        query: args.query.trim(),
        documentId: docId,
        topK: 5,
        gemini,
      });
      return { ok: true, data: chunks };
    }

    case 'create_memory': {
      if (!isNonEmptyString(args.content, 2000)) {
        return { ok: false, error: 'Memory content is required.' };
      }
      const category = sanitizeText(args.category, 60) || 'Context';
      const res = db
        .prepare(
          `INSERT INTO personal_memories (user_id, content, category, source, is_approved, created_at, updated_at)
           VALUES (?, ?, ?, 'ai', 1, ?, ?)`
        )
        .run(userId, args.content.trim(), category, now, now);
      const mem = db.prepare('SELECT * FROM personal_memories WHERE id = ? AND user_id = ?').get(res.lastInsertRowid, userId);
      return { ok: true, data: mem };
    }

    case 'retrieve_memory': {
      const query = sanitizeText(args.query, 200);
      const memories = query
        ? db
            .prepare(
              `SELECT * FROM personal_memories WHERE user_id = ? AND is_approved = 1 AND (content LIKE ? OR category LIKE ?) ORDER BY updated_at DESC LIMIT 25`
            )
            .all(userId, `%${query}%`, `%${query}%`)
        : db
            .prepare('SELECT * FROM personal_memories WHERE user_id = ? AND is_approved = 1 ORDER BY updated_at DESC LIMIT 25')
            .all(userId);
      return { ok: true, data: memories };
    }

    case 'create_reminder': {
      if (!isNonEmptyString(args.title, 200)) {
        return { ok: false, error: 'Reminder title is required.' };
      }
      const remindAt = normalizeIsoDate(args.remind_at);
      if (!remindAt) return { ok: false, error: 'Valid ISO remind_at timestamp is required.' };
      const recurrence = RECURRENCE_OPTIONS.includes(args.recurrence as (typeof RECURRENCE_OPTIONS)[number])
        ? (args.recurrence as string)
        : 'none';
      const description = sanitizeText(args.description, 1000);

      const res = db
        .prepare(
          `INSERT INTO reminders (user_id, title, description, remind_at, recurrence, is_completed, next_run_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(userId, args.title.trim(), description, remindAt, recurrence, remindAt, now, now);

      const reminder = db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').get(res.lastInsertRowid, userId);
      return { ok: true, data: reminder };
    }

    case 'list_reminders': {
      const includeCompleted = Boolean(args.include_completed);
      const rows = includeCompleted
        ? db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY remind_at ASC LIMIT 50').all(userId)
        : db
            .prepare('SELECT * FROM reminders WHERE user_id = ? AND is_completed = 0 ORDER BY remind_at ASC LIMIT 50')
            .all(userId);
      return { ok: true, data: rows };
    }

    case 'delete_reminder': {
      const reminderId = parsePositiveInt(args.reminder_id);
      if (!reminderId) return { ok: false, error: 'Valid reminder_id is required.' };
      const res = db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').run(reminderId, userId);
      if (res.changes === 0) return { ok: false, error: 'Reminder not found or access denied.' };
      return { ok: true, data: { deleted_reminder_id: reminderId } };
    }

    case 'get_analytics': {
      return {
        ok: true,
        data: {
          overview: getAnalyticsOverview(db, userId),
          weekly: getWeeklyAnalytics(db, userId),
        },
      };
    }

    case 'update_settings': {
      const current = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId) as
        | {
            theme: string;
            notifications_enabled: number;
            ai_model: string;
            timezone: string;
          }
        | undefined;
      if (!current) return { ok: false, error: 'User settings record not found.' };

      const theme = args.theme === 'light' || args.theme === 'dark' ? args.theme : current.theme;
      const notificationsEnabled =
        typeof args.notifications_enabled === 'boolean'
          ? args.notifications_enabled
            ? 1
            : 0
          : current.notifications_enabled;
      const aiModel = ALLOWED_TEXT_MODELS.includes(args.ai_model as (typeof ALLOWED_TEXT_MODELS)[number])
        ? (args.ai_model as string)
        : current.ai_model;
      const timezone = isNonEmptyString(args.timezone, 64) ? args.timezone.trim() : current.timezone;

      db.prepare(
        `UPDATE user_settings SET theme = ?, notifications_enabled = ?, ai_model = ?, timezone = ?, updated_at = ? WHERE user_id = ?`
      ).run(theme, notificationsEnabled, aiModel, timezone, now, userId);

      const updated = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId);
      return { ok: true, data: updated };
    }

    default:
      return { ok: false, error: `Unknown or unauthorized tool: ${toolName}` };
  }
}

function buildPendingConfirmation(
  db: Database.Database,
  userId: number,
  toolName: string,
  args: Record<string, unknown>
): PendingConfirmation | { error: string } {
  const id = `conf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (toolName === 'create_memory') {
    const content = sanitizeText(args.content, 2000);
    if (!content) return { error: 'Memory content is required.' };
    const category = sanitizeText(args.category, 60) || 'Context';
    return {
      id,
      toolName,
      args: { content, category },
      description: `Save personal memory (${category}): "${content}"`,
      kind: 'memory_approval',
    };
  }

  if (toolName === 'delete_task') {
    const taskId = parsePositiveInt(args.task_id);
    if (!taskId) return { error: 'Valid task_id is required.' };
    const row = db.prepare('SELECT id, title FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as
      | { id: number; title: string }
      | undefined;
    if (!row) return { error: 'Task not found or access denied.' };
    return {
      id,
      toolName,
      args: { task_id: taskId },
      description: `Permanently delete task #${row.id}: "${row.title}"`,
      kind: 'destructive',
    };
  }

  if (toolName === 'delete_event') {
    const eventId = parsePositiveInt(args.event_id);
    if (!eventId) return { error: 'Valid event_id is required.' };
    const row = db.prepare('SELECT id, title FROM calendar_events WHERE id = ? AND user_id = ?').get(eventId, userId) as
      | { id: number; title: string }
      | undefined;
    if (!row) return { error: 'Calendar event not found or access denied.' };
    return {
      id,
      toolName,
      args: { event_id: eventId },
      description: `Permanently delete calendar event #${row.id}: "${row.title}"`,
      kind: 'destructive',
    };
  }

  if (toolName === 'delete_note') {
    const noteId = parsePositiveInt(args.note_id);
    if (!noteId) return { error: 'Valid note_id is required.' };
    const row = db.prepare('SELECT id, title FROM notes WHERE id = ? AND user_id = ?').get(noteId, userId) as
      | { id: number; title: string }
      | undefined;
    if (!row) return { error: 'Note not found or access denied.' };
    return {
      id,
      toolName,
      args: { note_id: noteId },
      description: `Permanently delete note #${row.id}: "${row.title}"`,
      kind: 'destructive',
    };
  }

  if (toolName === 'delete_reminder') {
    const reminderId = parsePositiveInt(args.reminder_id);
    if (!reminderId) return { error: 'Valid reminder_id is required.' };
    const row = db.prepare('SELECT id, title FROM reminders WHERE id = ? AND user_id = ?').get(reminderId, userId) as
      | { id: number; title: string }
      | undefined;
    if (!row) return { error: 'Reminder not found or access denied.' };
    return {
      id,
      toolName,
      args: { reminder_id: reminderId },
      description: `Permanently delete reminder #${row.id}: "${row.title}"`,
      kind: 'destructive',
    };
  }

  return { error: `Confirmation metadata unavailable for ${toolName}` };
}
