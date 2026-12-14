import type Database from 'better-sqlite3';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './server/config.ts';
import { initDatabase } from './server/db/database.ts';
import { createAnalyticsRouter } from './server/routes/analytics.ts';
import { createAssistantRouter } from './server/routes/assistant.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createCalendarRouter } from './server/routes/calendar.ts';
import { createDocsRouter } from './server/routes/docs.ts';
import { createDocumentsRouter } from './server/routes/documents.ts';
import { createMemoryRouter } from './server/routes/memory.ts';
import { createNotesRouter } from './server/routes/notes.ts';
import { createRemindersRouter } from './server/routes/reminders.ts';
import { createSettingsRouter } from './server/routes/settings.ts';
import { createTasksRouter } from './server/routes/tasks.ts';
import { GeminiService, type GeminiClientInterface } from './server/services/gemini.ts';
import { ReminderScheduler } from './server/services/scheduler.ts';
import { createAuthMiddleware } from './server/utils/auth.ts';

export interface CreateAppOptions {
  dbPath?: string;
  uploadDir?: string;
  jwtSecret?: string;
  geminiClient?: GeminiClientInterface;
}

export function createApp(options: CreateAppOptions = {}): {
  app: express.Express;
  db: Database.Database;
  scheduler: ReminderScheduler;
} {
  const dbPath = options.dbPath ?? config.databasePath;
  const uploadDir = options.uploadDir ?? config.uploadDir;
  const jwtSecret = options.jwtSecret ?? config.jwtSecret;
  const gemini = options.geminiClient ?? new GeminiService();

  const db = initDatabase(dbPath);
  const scheduler = new ReminderScheduler(db);
  const requireAuth = createAuthMiddleware(db, jwtSecret);

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Same-origin / configured APP_URL CORS check (no wildcard on authenticated routes)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const host = req.headers.host;
      const allowedOrigins = new Set<string>([
        config.appUrl,
        ...(host ? [`https://${host}`, `http://${host}`] : []),
      ]);
      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'AI LifeOS', aiConfigured: gemini.isConfigured() });
  });

  app.use('/api/auth', createAuthRouter(db, jwtSecret));
  app.use('/api/tasks', requireAuth, createTasksRouter(db));
  app.use('/api/calendar', requireAuth, createCalendarRouter(db));
  app.use('/api/notes', requireAuth, createNotesRouter(db, gemini));
  app.use('/api/documents', requireAuth, createDocumentsRouter(db, uploadDir, gemini));
  app.use('/api/memory', requireAuth, createMemoryRouter(db));
  app.use('/api/reminders', requireAuth, createRemindersRouter(db));
  app.use('/api/analytics', requireAuth, createAnalyticsRouter(db));
  app.use('/api/assistant', requireAuth, createAssistantRouter(db, gemini));
  app.use('/api/settings', requireAuth, createSettingsRouter(db));
  app.use(createDocsRouter());

  // Global error handler for multer / unexpected errors
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(400).json({ error: message });
  });

  return { app, db, scheduler };
}

async function startServer() {
  const { app, scheduler } = createApp();
  scheduler.start(15000);

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`AI LifeOS server listening on http://0.0.0.0:${config.port}`);
  });
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start AI LifeOS server:', err);
    process.exit(1);
  });
}
