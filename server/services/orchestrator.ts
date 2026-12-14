import type { Content } from '@google/genai';
import type Database from 'better-sqlite3';
import { formatGeminiError, type GeminiClientInterface } from './gemini.ts';
import {
  executeTool,
  LIFEOS_TOOL_DECLARATIONS,
  type PendingConfirmation,
} from './tools.ts';

const MAX_TOOL_ITERATIONS = 5;

export interface ToolTraceEntry {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  requiresConfirmation?: boolean;
}

export interface OrchestratorOutput {
  conversationId: number;
  reply: string;
  toolTrace: ToolTraceEntry[];
  pendingConfirmations: PendingConfirmation[];
  aiAvailable: boolean;
}

export async function runAssistantTurn(params: {
  db: Database.Database;
  userId: number;
  userName: string;
  conversationId?: number;
  message: string;
  gemini: GeminiClientInterface;
}): Promise<OrchestratorOutput> {
  const { db, userId, userName, message, gemini } = params;
  const now = new Date().toISOString();

  // Ensure conversation belongs to user or create a new one
  let convId = params.conversationId;
  if (convId) {
    const existing = db
      .prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?')
      .get(convId, userId) as { id: number } | undefined;
    if (!existing) {
      throw new Error('CONVERSATION_NOT_FOUND');
    }
  } else {
    const title = message.trim().slice(0, 60) || 'New Conversation';
    const created = db
      .prepare('INSERT INTO conversations (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(userId, title, now, now);
    convId = Number(created.lastInsertRowid);
  }

  // Save user message
  db.prepare(
    `INSERT INTO chat_messages (conversation_id, user_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)`
  ).run(convId, userId, message.trim(), now);

  if (!gemini.isConfigured()) {
    const offlineMsg =
      'Live Gemini AI is currently not configured (`GEMINI_API_KEY` is missing). You can still manage all tasks, calendar events, notes, documents, memories, reminders, and analytics directly across the dashboard modules.';
    db.prepare(
      `INSERT INTO chat_messages (conversation_id, user_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)`
    ).run(convId, userId, offlineMsg, new Date().toISOString());
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), convId);
    return {
      conversationId: convId,
      reply: offlineMsg,
      toolTrace: [],
      pendingConfirmations: [],
      aiAvailable: false,
    };
  }

  // Gather user context: settings + approved personal memories + recent history
  const settings = db
    .prepare('SELECT ai_model, timezone FROM user_settings WHERE user_id = ?')
    .get(userId) as { ai_model: string; timezone: string } | undefined;

  const memories = db
    .prepare(
      'SELECT category, content FROM personal_memories WHERE user_id = ? AND is_approved = 1 ORDER BY updated_at DESC LIMIT 20'
    )
    .all(userId) as Array<{ category: string; content: string }>;

  const historyRows = db
    .prepare(
      `SELECT role, content FROM chat_messages
       WHERE conversation_id = ? AND user_id = ? AND role IN ('user', 'assistant')
       ORDER BY id DESC LIMIT 16`
    )
    .all(convId, userId) as Array<{ role: string; content: string }>;
  historyRows.reverse();

  const memoryBlock =
    memories.length > 0
      ? `\nApproved Personal Memories for ${userName}:\n${memories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}`
      : '';

  const systemInstruction = `You are AI LifeOS, an intelligent personal operating system assistant for ${userName}.
Current UTC time: ${now}. User timezone preference: ${settings?.timezone || 'UTC'}.
You interact with the user's workspace ONLY through the declared backend tools.
Rules:
1. When the user asks to create, list, update, complete, search, schedule, summarize, or view analytics, call the appropriate tools.
2. Convert relative dates like "tomorrow at 10 AM" into valid ISO-8601 timestamps relative to the current UTC time (${now}) and use a sensible 1-hour duration if end_time is omitted.
3. For destructive operations (deleting tasks, events, notes, reminders) or saving new personal memories (create_memory), call the tool normally — the backend will pause and ask the user for explicit confirmation before committing. Do not claim a deletion or memory save completed if confirmation is pending.
4. Keep responses concise, grounded in tool outputs, and helpful.${memoryBlock}`;

  const contents: Content[] = historyRows.map((row) => ({
    role: row.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: row.content }],
  }));

  const toolTrace: ToolTraceEntry[] = [];
  const pendingConfirmations: PendingConfirmation[] = [];
  let finalReply = '';

  try {
    for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
      const response = await gemini.generateWithTools({
        model: settings?.ai_model,
        systemInstruction,
        contents,
        tools: LIFEOS_TOOL_DECLARATIONS,
      });

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        finalReply = (response.text || '').trim();
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts: NonNullable<Content['parts']> = [];

      for (const call of calls) {
        const toolName = call.name || '';
        const toolArgs = (call.args || {}) as Record<string, unknown>;
        const result = await executeTool({
          db,
          userId,
          toolName,
          args: toolArgs,
          gemini,
          confirmed: false,
        });

        toolTrace.push({
          name: toolName,
          args: toolArgs,
          ok: result.ok,
          requiresConfirmation: Boolean(result.requiresConfirmation),
        });

        if (result.requiresConfirmation) {
          pendingConfirmations.push(result.requiresConfirmation);
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: result.ok
              ? { result: result.data }
              : { error: result.error || 'Tool execution failed.' },
          },
        });
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    if (!finalReply) {
      if (pendingConfirmations.length > 0) {
        finalReply = 'Please review and confirm the requested action below before I proceed.';
      } else {
        finalReply = 'I completed the requested actions.';
      }
    }
  } catch (err) {
    const formatted = formatGeminiError(err);
    finalReply = formatted.message;
  }

  const savedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_messages (conversation_id, user_id, role, content, tool_calls_json, pending_confirmation_json, created_at)
     VALUES (?, ?, 'assistant', ?, ?, ?, ?)`
  ).run(
    convId,
    userId,
    finalReply,
    toolTrace.length > 0 ? JSON.stringify(toolTrace) : null,
    pendingConfirmations.length > 0 ? JSON.stringify(pendingConfirmations) : null,
    savedAt
  );
  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(savedAt, convId);

  return {
    conversationId: convId,
    reply: finalReply,
    toolTrace,
    pendingConfirmations,
    aiAvailable: true,
  };
}
