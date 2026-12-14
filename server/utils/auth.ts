import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import path from 'path';
import { config } from '../config.ts';

export interface AuthUser {
  id: number;
  email: string;
  display_name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      tokenJti?: string;
      tokenExp?: number;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export async function signAccessToken(user: AuthUser, secret: string = config.jwtSecret): Promise<{ token: string; jti: string; expiresAt: string }> {
  const jti = crypto.randomUUID();
  const expiresInSeconds = config.accessTokenExpireMinutes * 60;
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
  const secretKey = new TextEncoder().encode(secret);

  const token = await new SignJWT({
    email: user.email,
    display_name: user.display_name,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(secretKey);

  return { token, jti, expiresAt };
}

export function createAuthMiddleware(db: Database.Database, secret: string = config.jwtSecret) {
  const secretKey = new TextEncoder().encode(secret);

  return async function requireAuth(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    try {
      const { payload } = await jwtVerify(token, secretKey);
      const userId = Number(payload.sub);
      const jti = typeof payload.jti === 'string' ? payload.jti : '';

      if (!Number.isInteger(userId) || userId <= 0 || !jti) {
        res.status(401).json({ error: 'Invalid token payload.' });
        return;
      }

      const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(jti);
      if (revoked) {
        res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
        return;
      }

      const user = db
        .prepare('SELECT id, email, display_name FROM users WHERE id = ?')
        .get(userId) as AuthUser | undefined;

      if (!user) {
        res.status(401).json({ error: 'User account no longer exists.' });
        return;
      }

      req.user = user;
      req.tokenJti = jti;
      req.tokenExp = typeof payload.exp === 'number' ? payload.exp : undefined;
      next();
    } catch {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }
  };
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();

  return function rateLimit(req: Request, res: Response, next: NextFunction) {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many attempts. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

export function resolveConfinedPath(baseDir: string, filename: string): string {
  const resolvedBase = path.resolve(baseDir);
  const safeName = path.basename(filename);
  const resolvedTarget = path.resolve(resolvedBase, safeName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path outside storage boundary.');
  }
  return resolvedTarget;
}
