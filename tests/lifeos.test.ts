import type { Content, FunctionDeclaration, GenerateContentResponse } from '@google/genai';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import type { GeminiClientInterface } from '../server/services/gemini.ts';
import { executeTool } from '../server/services/tools.ts';

class MockGeminiClient implements GeminiClientInterface {
  private turnCount = 0;

  isConfigured(): boolean {
    return true;
  }

  async generateText(params: { prompt: string }): Promise<string> {
    return `Mocked summary/answer for: ${params.prompt.slice(0, 60)}`;
  }

  async embedText(text: string): Promise<number[] | null> {
    // Deterministic 4-dim vector based on text hash
    let sum = 0;
    for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
    return [
      (sum % 100) / 100,
      text.toLowerCase().includes('architecture') ? 0.95 : 0.1,
      text.toLowerCase().includes('security') ? 0.9 : 0.2,
      0.5,
    ];
  }

  async generateWithTools(params: {
    contents: Content[];
    tools: FunctionDeclaration[];
  }): Promise<GenerateContentResponse> {
    this.turnCount++;
    const last = params.contents[params.contents.length - 1];
    const hasFunctionResponse = last?.parts?.some((p) => Boolean(p.functionResponse));

    if (hasFunctionResponse) {
      const fnResp = last.parts?.find((p) => p.functionResponse)?.functionResponse;
      if (fnResp?.name === 'delete_task') {
        return {
          text: 'Please confirm before I permanently delete that task.',
        } as unknown as GenerateContentResponse;
      }
      if (fnResp?.name === 'create_memory') {
        return {
          text: 'Please confirm saving that personal memory.',
        } as unknown as GenerateContentResponse;
      }
      return {
        text: `Executed ${fnResp?.name} successfully.`,
      } as unknown as GenerateContentResponse;
    }

    const userText = last?.parts?.[0]?.text || '';
    if (userText.toLowerCase().includes('delete task')) {
      const match = userText.match(/(\d+)/);
      const taskId = match ? Number(match[1]) : 1;
      const callPart = {
        functionCall: {
          id: `call_del_${this.turnCount}`,
          name: 'delete_task',
          args: { task_id: taskId },
        },
      };
      return {
        functionCalls: [callPart.functionCall],
        candidates: [{ content: { role: 'model', parts: [callPart] } }],
      } as unknown as GenerateContentResponse;
    }

    if (userText.toLowerCase().includes('remember that')) {
      const callPart = {
        functionCall: {
          id: `call_mem_${this.turnCount}`,
          name: 'create_memory',
          args: { content: 'Prefers morning deep work sessions', category: 'Preferences' },
        },
      };
      return {
        functionCalls: [callPart.functionCall],
        candidates: [{ content: { role: 'model', parts: [callPart] } }],
      } as unknown as GenerateContentResponse;
    }

    const callPart = {
      functionCall: {
        id: `call_task_${this.turnCount}`,
        name: 'create_task',
        args: { title: 'Complete my Python assignment', priority: 'High' },
      },
    };
    return {
      functionCalls: [callPart.functionCall],
      candidates: [{ content: { role: 'model', parts: [callPart] } }],
    } as unknown as GenerateContentResponse;
  }
}

function createMinimalValidPdf(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

describe('AI LifeOS Full-Stack Integration Suite', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpDir = '';
  let scheduler: ReturnType<typeof createApp>['scheduler'];
  let db: ReturnType<typeof createApp>['db'];

  let tokenA = '';
  let tokenB = '';
  let userAId = 0;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifeos-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const uploadDir = path.join(tmpDir, 'uploads');

    const created = createApp({
      dbPath,
      uploadDir,
      jwtSecret: 'test-only-jwt-secret-key-for-vitest-suite',
      geminiClient: new MockGeminiClient(),
    });

    db = created.db;
    scheduler = created.scheduler;

    await new Promise<void>((resolve) => {
      server = created.app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    scheduler.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function apiJson(urlPath: string, options: RequestInit = {}, token?: string) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('Authentication: register, duplicate rejection, login, wrong password, protected route, logout', async () => {
    const regA = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'alice@example.com',
        display_name: 'Alice',
        password: 'Password123!',
      }),
    });
    expect(regA.status).toBe(201);
    expect(regA.data.access_token).toBeTruthy();
    tokenA = regA.data.access_token;
    userAId = regA.data.user.id;

    const dup = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'alice@example.com',
        display_name: 'Alice Dup',
        password: 'Password123!',
      }),
    });
    expect(dup.status).toBe(409);

    const regB = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'bob@example.com',
        display_name: 'Bob',
        password: 'Password123!',
      }),
    });
    expect(regB.status).toBe(201);
    tokenB = regB.data.access_token;

    const badLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@example.com', password: 'WrongPassword' }),
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@example.com', password: 'Password123!' }),
    });
    expect(goodLogin.status).toBe(200);
    tokenA = goodLogin.data.access_token;

    const unauth = await apiJson('/api/tasks');
    expect(unauth.status).toBe(401);

    // Register a temp user to verify logout token revocation
    const tempReg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'temp@example.com',
        display_name: 'Temp',
        password: 'Password123!',
      }),
    });
    const tempToken = tempReg.data.access_token;
    const logoutRes = await apiJson('/api/auth/logout', { method: 'POST' }, tempToken);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await apiJson('/api/auth/me', {}, tempToken);
    expect(afterLogout.status).toBe(401);
  });

  it('Tasks: CRUD operations and cross-user access prevention', async () => {
    const created = await apiJson(
      '/api/tasks',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Write database migrations',
          priority: 'Urgent',
          category: 'Engineering',
        }),
      },
      tokenA
    );
    expect(created.status).toBe(201);
    const taskId = created.data.task.id;

    // Cross-user isolation check
    const crossGet = await apiJson(`/api/tasks/${taskId}`, {}, tokenB);
    expect(crossGet.status).toBe(404);

    const crossDel = await apiJson(`/api/tasks/${taskId}`, { method: 'DELETE' }, tokenB);
    expect(crossDel.status).toBe(404);

    const list = await apiJson('/api/tasks', {}, tokenA);
    expect(list.status).toBe(200);
    expect(list.data.tasks.length).toBe(1);

    const completed = await apiJson(
      `/api/tasks/${taskId}`,
      {
        method: 'PUT',
        body: JSON.stringify({ status: 'Completed' }),
      },
      tokenA
    );
    expect(completed.status).toBe(200);
    expect(completed.data.task.status).toBe('Completed');
    expect(completed.data.task.completed_at).toBeTruthy();

    // Create an extra pending task for analytics verification, then delete a third one
    const tempTask = await apiJson(
      '/api/tasks',
      { method: 'POST', body: JSON.stringify({ title: 'Temp Task', priority: 'Low' }) },
      tokenA
    );
    const del = await apiJson(`/api/tasks/${tempTask.data.task.id}`, { method: 'DELETE' }, tokenA);
    expect(del.status).toBe(200);
  });

  it('Calendar: CRUD and overlapping schedule conflict detection', async () => {
    const ev1 = await apiJson(
      '/api/calendar/events',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Architecture Review',
          start_time: '2026-12-20T10:00:00.000Z',
          end_time: '2026-12-20T11:00:00.000Z',
          category: 'Work',
        }),
      },
      tokenA
    );
    expect(ev1.status).toBe(201);
    expect(ev1.data.conflicts.length).toBe(0);

    // Overlapping event should report conflict (and reject if reject_conflicts: true)
    const overlapReject = await apiJson(
      '/api/calendar/events',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Conflicting Sync',
          start_time: '2026-12-20T10:30:00.000Z',
          end_time: '2026-12-20T11:30:00.000Z',
          reject_conflicts: true,
        }),
      },
      tokenA
    );
    expect(overlapReject.status).toBe(409);
    expect(overlapReject.data.conflicts.length).toBe(1);

    const updated = await apiJson(
      `/api/calendar/events/${ev1.data.event.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({ title: 'Updated Architecture Review' }),
      },
      tokenA
    );
    expect(updated.status).toBe(200);
    expect(updated.data.event.title).toBe('Updated Architecture Review');
  });

  it('Notes: create, update, search, summarize, delete', async () => {
    const created = await apiJson(
      '/api/notes',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Vector Databases',
          content: 'Cosine similarity measures semantic closeness between embeddings.',
          category: 'Study',
          is_pinned: true,
        }),
      },
      tokenA
    );
    expect(created.status).toBe(201);
    const noteId = created.data.note.id;

    const search = await apiJson('/api/notes/search?q=Cosine', {}, tokenA);
    expect(search.status).toBe(200);
    expect(search.data.notes.length).toBe(1);

    const sum = await apiJson(`/api/notes/${noteId}/summarize`, { method: 'POST' }, tokenA);
    expect(sum.status).toBe(200);
    expect(sum.data.summary).toContain('Mocked summary');

    const del = await apiJson(`/api/notes/${noteId}`, { method: 'DELETE' }, tokenA);
    expect(del.status).toBe(200);
  });

  it('Documents (RAG): upload TXT & PDF, reject unsupported, extract/retrieve, enforce isolation', async () => {
    // 1. Upload TXT
    const txtForm = new FormData();
    txtForm.append(
      'file',
      new Blob(['AI LifeOS architecture uses SQLite and Gemini embeddings for private search.'], {
        type: 'text/plain',
      }),
      'architecture.txt'
    );
    const txtRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: txtForm,
    });
    expect(txtRes.status).toBe(201);
    const txtDoc = await txtRes.json();
    expect(txtDoc.document.status).toBe('ready');
    expect(txtDoc.document.chunk_count).toBeGreaterThan(0);

    // 2. Upload minimal PDF
    const pdfBuf = createMinimalValidPdf('Security requires strict per-user isolation.');
    const pdfForm = new FormData();
    pdfForm.append('file', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'security.pdf');
    const pdfRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: pdfForm,
    });
    expect(pdfRes.status).toBe(201);
    const pdfDoc = await pdfRes.json();
    expect(pdfDoc.document.status).toBe('ready');

    // 3. Reject unsupported file
    const badForm = new FormData();
    badForm.append('file', new Blob(['binary'], { type: 'application/octet-stream' }), 'malware.exe');
    const badRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: badForm,
    });
    expect(badRes.status).toBe(400);

    // 4. Retrieval for User A finds chunks; User B gets 0 chunks and 404 on ask
    const searchA = await apiJson('/api/documents/search?q=architecture', {}, tokenA);
    expect(searchA.status).toBe(200);
    expect(searchA.data.results.length).toBeGreaterThan(0);

    const searchB = await apiJson('/api/documents/search?q=architecture', {}, tokenB);
    expect(searchB.status).toBe(200);
    expect(searchB.data.results.length).toBe(0);

    const askB = await apiJson(
      `/api/documents/${txtDoc.document.id}/ask`,
      { method: 'POST', body: JSON.stringify({ question: 'What database?' }) },
      tokenB
    );
    expect(askB.status).toBe(404);
  });

  it('Memory: CRUD and approval flow', async () => {
    const created = await apiJson(
      '/api/memory',
      {
        method: 'POST',
        body: JSON.stringify({ content: 'Likes concise bullet summaries', category: 'Preferences' }),
      },
      tokenA
    );
    expect(created.status).toBe(201);
    const memId = created.data.memory.id;

    const updated = await apiJson(
      `/api/memory/${memId}`,
      {
        method: 'PUT',
        body: JSON.stringify({ content: 'Prefers ultra-concise bullet summaries' }),
      },
      tokenA
    );
    expect(updated.status).toBe(200);
    expect(updated.data.memory.content).toContain('ultra-concise');

    const list = await apiJson('/api/memory', {}, tokenA);
    expect(list.data.memories.length).toBe(1);

    const del = await apiJson(`/api/memory/${memId}`, { method: 'DELETE' }, tokenA);
    expect(del.status).toBe(200);
  });

  it('Reminders: CRUD, completion, persistent scheduler trigger and recurrence', async () => {
    const pastIso = new Date(Date.now() - 60 * 1000).toISOString();
    const created = await apiJson(
      '/api/reminders',
      {
        method: 'POST',
        body: JSON.stringify({
          title: 'Daily Standup',
          remind_at: pastIso,
          recurrence: 'daily',
        }),
      },
      tokenA
    );
    expect(created.status).toBe(201);
    const remId = created.data.reminder.id;

    // Trigger scheduler tick deterministically
    const triggered = scheduler.tick(new Date());
    expect(triggered).toBeGreaterThanOrEqual(1);

    // Second immediate tick must not duplicate trigger for advanced future next_run_at
    const duplicateTick = scheduler.tick(new Date());
    expect(duplicateTick).toBe(0);

    const notifs = await apiJson('/api/reminders/notifications/list', {}, tokenA);
    expect(notifs.data.notifications.some((n: { title: string }) => n.title.includes('Daily Standup'))).toBe(true);

    const complete = await apiJson(
      `/api/reminders/${remId}`,
      { method: 'PUT', body: JSON.stringify({ is_completed: true }) },
      tokenA
    );
    expect(complete.status).toBe(200);
    expect(complete.data.reminder.is_completed).toBe(1);
  });

  it('Analytics: verifies task counts and completion percentage against real DB state', async () => {
    const ov = await apiJson('/api/analytics/overview', {}, tokenA);
    expect(ov.status).toBe(200);
    expect(ov.data.total_tasks).toBe(1);
    expect(ov.data.completed_tasks).toBe(1);
    expect(ov.data.completion_percentage).toBe(100);

    const weekly = await apiJson('/api/analytics/weekly', {}, tokenA);
    expect(weekly.status).toBe(200);
    expect(weekly.data.days.length).toBe(7);

    const monthly = await apiJson('/api/analytics/monthly', {}, tokenA);
    expect(monthly.status).toBe(200);
    expect(monthly.data.weeks.length).toBe(4);
  });

  it('AI Assistant: mocked Gemini function calling, tool validation, destructive confirmation & memory approval', async () => {
    // 1. Direct tool validation: unauthorized tool rejected
    const badTool = await executeTool({
      db,
      userId: userAId,
      toolName: 'drop_database',
      args: {},
      gemini: new MockGeminiClient(),
    });
    expect(badTool.ok).toBe(false);

    // 2. Chat triggers create_task via MockGeminiClient
    const chatRes = await apiJson(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({ message: 'Create a task called Complete my Python assignment' }),
      },
      tokenA
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.data.toolTrace[0].name).toBe('create_task');
    expect(chatRes.data.toolTrace[0].ok).toBe(true);

    const tasksAfter = await apiJson('/api/tasks', {}, tokenA);
    const pythonTask = tasksAfter.data.tasks.find(
      (t: { title: string }) => t.title === 'Complete my Python assignment'
    );
    expect(pythonTask).toBeTruthy();

    // 3. Destructive delete_task requires confirmation first
    const delChat = await apiJson(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: chatRes.data.conversationId,
          message: `Delete task ${pythonTask.id}`,
        }),
      },
      tokenA
    );
    expect(delChat.status).toBe(200);
    expect(delChat.data.pendingConfirmations.length).toBe(1);
    expect(delChat.data.pendingConfirmations[0].kind).toBe('destructive');

    // Task must still exist before user confirms
    const stillExists = await apiJson(`/api/tasks/${pythonTask.id}`, {}, tokenA);
    expect(stillExists.status).toBe(200);

    // Confirm deletion
    const confirmDel = await apiJson(
      '/api/assistant/confirm',
      {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: chatRes.data.conversationId,
          confirmation_id: delChat.data.pendingConfirmations[0].id,
          decision: 'confirm',
        }),
      },
      tokenA
    );
    expect(confirmDel.status).toBe(200);
    expect(confirmDel.data.status).toBe('executed');

    const afterConfirm = await apiJson(`/api/tasks/${pythonTask.id}`, {}, tokenA);
    expect(afterConfirm.status).toBe(404);

    // 4. Memory creation via AI requires explicit user approval
    const memChat = await apiJson(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: chatRes.data.conversationId,
          message: 'Please remember that I prefer morning deep work',
        }),
      },
      tokenA
    );
    expect(memChat.status).toBe(200);
    expect(memChat.data.pendingConfirmations.length).toBe(1);
    expect(memChat.data.pendingConfirmations[0].kind).toBe('memory_approval');
  });
});
