import type Database from 'better-sqlite3';
import { Router } from 'express';
import type { GeminiClientInterface } from '../services/gemini.ts';
import { runAssistantTurn } from '../services/orchestrator.ts';
import { executeTool, type PendingConfirmation } from '../services/tools.ts';
import { isNonEmptyString, parsePositiveInt } from '../utils/validation.ts';

export function createAssistantRouter(db: Database.Database, gemini: GeminiClientInterface) {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json({
      aiAvailable: gemini.isConfigured(),
    });
  });

  router.get('/conversations', (req, res) => {
    const conversations = db
      .prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40')
      .all(req.user!.id);
    res.json({ conversations });
  });

  router.get('/conversations/:id', (req, res) => {
    const convId = parsePositiveInt(req.params.id);
    if (!convId) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(convId, req.user!.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const messages = db
      .prepare('SELECT * FROM chat_messages WHERE conversation_id = ? AND user_id = ? ORDER BY id ASC')
      .all(convId, req.user!.id);

    res.json({ conversation, messages });
  });

  router.delete('/conversations/:id', (req, res) => {
    const convId = parsePositiveInt(req.params.id);
    if (!convId) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const result = db
      .prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?')
      .run(convId, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ deleted: true, id: convId });
  });

  router.post('/chat', async (req, res) => {
    const message = req.body?.message;
    if (!isNonEmptyString(message, 4000)) {
      res.status(400).json({ error: 'Message is required (max 4000 characters).' });
      return;
    }

    const conversationId = req.body?.conversation_id
      ? parsePositiveInt(req.body.conversation_id) ?? undefined
      : undefined;

    try {
      const output = await runAssistantTurn({
        db,
        userId: req.user!.id,
        userName: req.user!.display_name,
        conversationId,
        message,
        gemini,
      });
      res.json(output);
    } catch (err) {
      if (err instanceof Error && err.message === 'CONVERSATION_NOT_FOUND') {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      res.status(500).json({ error: 'Failed to process AI assistant request.' });
    }
  });

  router.post('/confirm', async (req, res) => {
    const userId = req.user!.id;
    const convId = parsePositiveInt(req.body?.conversation_id);
    const confirmationId = typeof req.body?.confirmation_id === 'string' ? req.body.confirmation_id : '';
    const decision = req.body?.decision === 'confirm' ? 'confirm' : 'cancel';

    if (!convId || !confirmationId) {
      res.status(400).json({ error: 'conversation_id and confirmation_id are required.' });
      return;
    }

    const messages = db
      .prepare(
        `SELECT id, pending_confirmation_json FROM chat_messages
         WHERE conversation_id = ? AND user_id = ? AND pending_confirmation_json IS NOT NULL
         ORDER BY id DESC LIMIT 10`
      )
      .all(convId, userId) as Array<{ id: number; pending_confirmation_json: string }>;

    let matchedMessageId: number | null = null;
    let matchedItem: PendingConfirmation | null = null;
    let remaining: PendingConfirmation[] = [];

    for (const msg of messages) {
      try {
        const list = JSON.parse(msg.pending_confirmation_json) as PendingConfirmation[];
        const found = list.find((c) => c.id === confirmationId);
        if (found) {
          matchedMessageId = msg.id;
          matchedItem = found;
          remaining = list.filter((c) => c.id !== confirmationId);
          break;
        }
      } catch {
        // ignore parse errors
      }
    }

    if (!matchedItem || !matchedMessageId) {
      res.status(404).json({ error: 'Pending confirmation action not found or already resolved.' });
      return;
    }

    db.prepare('UPDATE chat_messages SET pending_confirmation_json = ? WHERE id = ? AND user_id = ?').run(
      remaining.length > 0 ? JSON.stringify(remaining) : null,
      matchedMessageId,
      userId
    );

    const now = new Date().toISOString();

    if (decision === 'cancel') {
      const cancelMsg = `Cancelled action: ${matchedItem.description}`;
      db.prepare(
        `INSERT INTO chat_messages (conversation_id, user_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)`
      ).run(convId, userId, cancelMsg, now);
      res.json({ status: 'cancelled', message: cancelMsg });
      return;
    }

    const result = await executeTool({
      db,
      userId,
      toolName: matchedItem.toolName,
      args: matchedItem.args,
      gemini,
      confirmed: true,
    });

    const outcomeMsg = result.ok
      ? `Confirmed and completed: ${matchedItem.description}`
      : `Action failed: ${result.error || 'Unknown error'}`;

    db.prepare(
      `INSERT INTO chat_messages (conversation_id, user_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)`
    ).run(convId, userId, outcomeMsg, now);
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);

    res.json({
      status: result.ok ? 'executed' : 'failed',
      message: outcomeMsg,
      result: result.data,
    });
  });

  return router;
}
