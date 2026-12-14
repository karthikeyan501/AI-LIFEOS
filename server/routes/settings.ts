import type Database from 'better-sqlite3';
import { Router } from 'express';
import { ALLOWED_TEXT_MODELS } from '../services/gemini.ts';
import { hashPassword, verifyPassword } from '../utils/auth.ts';
import { isNonEmptyString, isValidEmail } from '../utils/validation.ts';

export function createSettingsRouter(db: Database.Database) {
  const router = Router();

  router.get('/', (req, res) => {
    const user = db
      .prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
      .get(req.user!.id);
    const settings = db
      .prepare('SELECT * FROM user_settings WHERE user_id = ?')
      .get(req.user!.id);
    res.json({ user, settings, available_models: ALLOWED_TEXT_MODELS });
  });

  router.put('/', (req, res) => {
    const userId = req.user!.id;
    const current = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId) as
      | {
          theme: string;
          notifications_enabled: number;
          reminder_lead_minutes: number;
          ai_model: string;
          timezone: string;
          auto_memory_prompt: number;
        }
      | undefined;

    if (!current) {
      res.status(404).json({ error: 'Settings record not found.' });
      return;
    }

    const body = req.body || {};
    const theme = body.theme === 'light' || body.theme === 'dark' ? body.theme : current.theme;
    const notificationsEnabled =
      typeof body.notifications_enabled === 'boolean'
        ? body.notifications_enabled
          ? 1
          : 0
        : current.notifications_enabled;
    const reminderLeadMinutes =
      typeof body.reminder_lead_minutes === 'number' && body.reminder_lead_minutes >= 0
        ? Math.min(Math.floor(body.reminder_lead_minutes), 1440)
        : current.reminder_lead_minutes;
    const aiModel = ALLOWED_TEXT_MODELS.includes(body.ai_model) ? body.ai_model : current.ai_model;
    const timezone = isNonEmptyString(body.timezone, 64) ? body.timezone.trim() : current.timezone;
    const autoMemoryPrompt =
      typeof body.auto_memory_prompt === 'boolean'
        ? body.auto_memory_prompt
          ? 1
          : 0
        : current.auto_memory_prompt;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE user_settings
       SET theme = ?, notifications_enabled = ?, reminder_lead_minutes = ?, ai_model = ?, timezone = ?, auto_memory_prompt = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(theme, notificationsEnabled, reminderLeadMinutes, aiModel, timezone, autoMemoryPrompt, now, userId);

    const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId);
    res.json({ settings });
  });

  router.put('/profile', (req, res) => {
    const userId = req.user!.id;
    const body = req.body || {};

    const current = db
      .prepare('SELECT id, email, display_name, password_hash FROM users WHERE id = ?')
      .get(userId) as { id: number; email: string; display_name: string; password_hash: string } | undefined;

    if (!current) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const displayName =
      body.display_name !== undefined
        ? isNonEmptyString(body.display_name, 80)
          ? body.display_name.trim()
          : null
        : current.display_name;
    if (displayName === null) {
      res.status(400).json({ error: 'Display name must be 1-80 characters.' });
      return;
    }

    let email = current.email;
    if (body.email !== undefined && body.email.trim().toLowerCase() !== current.email) {
      const candidate = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!isValidEmail(candidate)) {
        res.status(400).json({ error: 'Invalid email address.' });
        return;
      }
      // Require current password verification when changing email
      if (!body.current_password || !verifyPassword(String(body.current_password), current.password_hash)) {
        res.status(403).json({ error: 'Current password is required to change your email address.' });
        return;
      }
      const conflict = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(candidate, userId);
      if (conflict) {
        res.status(409).json({ error: 'Email is already in use by another account.' });
        return;
      }
      email = candidate;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET display_name = ?, email = ?, updated_at = ? WHERE id = ?').run(
      displayName,
      email,
      now,
      userId
    );

    const user = db.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?').get(userId);
    res.json({ user });
  });

  router.put('/password', (req, res) => {
    const userId = req.user!.id;
    const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
    const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Current password and new password are required.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be 8-128 characters.' });
      return;
    }

    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
      | { password_hash: string }
      | undefined;
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      res.status(403).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextHash,
      new Date().toISOString(),
      userId
    );

    res.json({ message: 'Password updated successfully.' });
  });

  return router;
}
