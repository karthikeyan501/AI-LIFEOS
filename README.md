# AI LifeOS — Intelligent Personal Operating System

AI LifeOS is a full-stack personal productivity operating system built with React 19, TypeScript, Tailwind CSS v4, Express, SQLite (`better-sqlite3`), Chart.js, FullCalendar, and the Google `@google/genai` SDK.

## Implemented Modules

1. **AI Assistant (`/api/assistant`)**: Gemini function-calling orchestrator (`gemini-4-hydrogen`) with 20 validated backend tools, conversation history, tool execution traces, and explicit user confirmation cards before destructive actions or saving personal memories.
2. **Task Management (`/api/tasks`)**: Full CRUD, priority (`Low`, `Medium`, `High`, `Urgent`), status (`Pending`, `In Progress`, `Completed`), categories, due dates, search, filtering, and sorting.
3. **Smart Calendar (`/api/calendar`)**: FullCalendar Month/Week/Day views, drag-and-drop rescheduling, categories, event reminders, and overlap conflict detection.
4. **Smart Notes (`/api/notes`)**: Master-detail editor, search, pin/archive controls, and Gemini AI summarization.
5. **Document Intelligence (`/api/documents`)**: Drag-and-drop PDF & TXT upload, `unpdf` text extraction, overlapping chunking, `gemini-embedding-2` vector generation, cosine + keyword hybrid retrieval, strict per-user isolation, and grounded Q&A with chunk citations.
6. **Personal AI Memory (`/api/memory`)**: Categorized long-term memory ledger with search and explicit user approval workflow.
7. **Smart Reminders (`/api/reminders`)**: One-time and recurring (`daily`, `weekly`, `monthly`) reminders backed by a persistent database scheduler (`ReminderScheduler`) and in-app notification feed.
8. **Productivity Analytics (`/api/analytics`)**: Live SQL-computed KPIs, 7-day activity, 4-week trend, priority distribution, and calendar category breakdown rendered via Chart.js.
9. **Authentication (`/api/auth`)**: Registration, login, scrypt password hashing, signed JWT Bearer tokens (`jose`), token revocation on logout, and rate-limited auth endpoints.
10. **Settings (`/api/settings`)**: Profile editing, password verification for email/password changes, dark/light theme persistence, notification lead time, timezone, and Gemini model selection.

## Local Development

```bash
npm install
npm run dev
```

- Application UI: `http://localhost:3000`
- API Documentation: `http://localhost:3000/docs`
- OpenAPI JSON: `http://localhost:3000/api/openapi.json`

## Testing & Verification

```bash
npm test
npm run lint
npm run build
```

## Docker Deployment

```bash
docker compose up --build -d
```
