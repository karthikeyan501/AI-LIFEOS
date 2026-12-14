import { Router } from 'express';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'AI LifeOS API',
    version: '1.0.0',
    description:
      'REST API for AI LifeOS — Personal Operating System featuring JWT Authentication, Tasks, Smart Calendar, Notes, RAG Documents, Personal Memory, Reminders, Analytics, Settings, and Gemini Function Calling.',
  },
  paths: {
    '/api/auth/register': { post: { summary: 'Register a new user account', tags: ['Auth'] } },
    '/api/auth/login': { post: { summary: 'Authenticate and receive JWT Bearer token', tags: ['Auth'] } },
    '/api/auth/logout': { post: { summary: 'Revoke current session token', tags: ['Auth'] } },
    '/api/auth/me': { get: { summary: 'Get authenticated user profile & settings', tags: ['Auth'] } },
    '/api/tasks': {
      get: { summary: 'List filtered/sorted tasks', tags: ['Tasks'] },
      post: { summary: 'Create a task', tags: ['Tasks'] },
    },
    '/api/tasks/{id}': {
      get: { summary: 'Get task by ID', tags: ['Tasks'] },
      put: { summary: 'Update task', tags: ['Tasks'] },
      delete: { summary: 'Delete task', tags: ['Tasks'] },
    },
    '/api/calendar/events': {
      get: { summary: 'List calendar events', tags: ['Calendar'] },
      post: { summary: 'Create event with conflict detection', tags: ['Calendar'] },
    },
    '/api/calendar/events/{id}': {
      put: { summary: 'Update or drag-reschedule event', tags: ['Calendar'] },
      delete: { summary: 'Delete calendar event', tags: ['Calendar'] },
    },
    '/api/notes': {
      get: { summary: 'List notes', tags: ['Notes'] },
      post: { summary: 'Create note', tags: ['Notes'] },
    },
    '/api/notes/search': { get: { summary: 'Search notes', tags: ['Notes'] } },
    '/api/notes/{id}/summarize': { post: { summary: 'Summarize note with Gemini', tags: ['Notes'] } },
    '/api/documents/upload': { post: { summary: 'Upload PDF/TXT for RAG ingestion', tags: ['Documents'] } },
    '/api/documents': { get: { summary: 'List user documents', tags: ['Documents'] } },
    '/api/documents/{id}/ask': { post: { summary: 'Ask grounded question over document chunks', tags: ['Documents'] } },
    '/api/memory': {
      get: { summary: 'List personal memories', tags: ['Memory'] },
      post: { summary: 'Add personal memory', tags: ['Memory'] },
    },
    '/api/reminders': {
      get: { summary: 'List reminders', tags: ['Reminders'] },
      post: { summary: 'Create timed or recurring reminder', tags: ['Reminders'] },
    },
    '/api/analytics/overview': { get: { summary: 'Task & workspace overview metrics', tags: ['Analytics'] } },
    '/api/analytics/weekly': { get: { summary: '7-day productivity trend', tags: ['Analytics'] } },
    '/api/analytics/monthly': { get: { summary: '4-week productivity trend', tags: ['Analytics'] } },
    '/api/assistant/chat': { post: { summary: 'Send message to Gemini AI orchestrator', tags: ['AI Assistant'] } },
    '/api/assistant/confirm': { post: { summary: 'Confirm or cancel pending AI tool action', tags: ['AI Assistant'] } },
    '/api/settings': {
      get: { summary: 'Get preferences', tags: ['Settings'] },
      put: { summary: 'Update preferences', tags: ['Settings'] },
    },
  },
};

export function createDocsRouter() {
  const router = Router();

  router.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  router.get('/docs', (_req, res) => {
    const entries = Object.entries(openApiSpec.paths)
      .map(([pathUrl, methods]) => {
        const methodBadges = Object.entries(methods as Record<string, { summary: string; tags?: string[] }>)
          .map(
            ([m, info]) =>
              `<div class="endpoint"><span class="method ${m}">${m.toUpperCase()}</span><code>${pathUrl}</code><span class="summary">${info.summary}</span></div>`
          )
          .join('');
        return methodBadges;
      })
      .join('');

    res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AI LifeOS API Reference</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0B1120; color: #F1F5F9; max-width: 960px; margin: 0 auto; padding: 32px 20px; }
    h1 { font-size: 24px; margin-bottom: 6px; }
    p { color: #94A3B8; margin-bottom: 24px; }
    .endpoint { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid #1E293B; background: #111827; border-radius: 8px; margin-bottom: 8px; }
    .method { font-size: 11px; font-weight: 700; padding: 4px 8px; border-radius: 4px; min-width: 58px; text-align: center; }
    .get { background: #1E3A8A; color: #93C5FD; }
    .post { background: #14532D; color: #86EFAC; }
    .put { background: #78350F; color: #FCD34D; }
    .delete { background: #7F1D1D; color: #FCA5A5; }
    code { font-family: ui-monospace, monospace; color: #E2E8F0; font-size: 13px; }
    .summary { margin-left: auto; color: #94A3B8; font-size: 13px; }
    a { color: #60A5FA; }
  </style>
</head>
<body>
  <h1>AI LifeOS — REST API Documentation</h1>
  <p>OpenAPI 3.0.3 JSON available at <a href="/api/openapi.json">/api/openapi.json</a>. Protected routes require <code>Authorization: Bearer &lt;token&gt;</code>.</p>
  ${entries}
</body>
</html>`);
  });

  return router;
}
