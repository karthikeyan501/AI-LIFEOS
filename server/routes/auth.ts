import type Database from 'better-sqlite3';
import { Router } from 'express';
import {
  createAuthMiddleware,
  createRateLimiter,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from '../utils/auth.ts';
import { isNonEmptyString, isValidEmail } from '../utils/validation.ts';

export function createAuthRouter(db: Database.Database, jwtSecret?: string) {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, jwtSecret);
  const authLimiter = createRateLimiter(30, 60 * 1000);

  router.post('/register', authLimiter, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayName = typeof req.body?.display_name === 'string' ? req.body.display_name.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!isNonEmptyString(displayName, 80)) {
      res.status(400).json({ error: 'Display name is required (max 80 characters).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    const tx = db.transaction(() => {
      const insertUser = db
        .prepare(
          `INSERT INTO users (email, display_name, password_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(email, displayName, passwordHash, now, now);

      const userId = Number(insertUser.lastInsertRowid);
      db.prepare(
        `INSERT INTO user_settings (user_id, theme, notifications_enabled, reminder_lead_minutes, ai_model, timezone, auto_memory_prompt, updated_at)
         VALUES (?, 'dark', 1, 15, 'gemini-4-hydrogen', 'UTC', 1, ?)`
      ).run(userId, now);

      return userId;
    });

    const userId = tx();
    const user = { id: userId, email, display_name: displayName };
    const { token } = await signAccessToken(user, jwtSecret);

    res.status(201).json({
      access_token: token,
      token_type: 'bearer',
      user,
    });
  });

  router.post('/login', authLimiter, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT id, email, display_name, password_hash FROM users WHERE email = ?')
      .get(email) as
      | { id: number; email: string; display_name: string; password_hash: string }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = { id: row.id, email: row.email, display_name: row.display_name };
    const { token } = await signAccessToken(user, jwtSecret);

    res.json({
      access_token: token,
      token_type: 'bearer',
      user,
    });
  });

  router.post('/logout', requireAuth, (req, res) => {
    if (req.tokenJti) {
      const expiresAt = req.tokenExp
        ? new Date(req.tokenExp * 1000).toISOString()
        : new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      db.prepare('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(
        req.tokenJti,
        expiresAt
      );
    }
    res.json({ message: 'Logged out successfully.' });
  });

  router.get('/me', requireAuth, (req, res) => {
    const settings = db
      .prepare('SELECT * FROM user_settings WHERE user_id = ?')
      .get(req.user!.id);
    res.json({
      user: req.user,
      settings,
    });
  });

  return router;
}
