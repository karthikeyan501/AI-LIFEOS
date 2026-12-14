import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const ephemeralSecret = crypto.randomBytes(32).toString('hex');

export interface AppConfig {
  port: number;
  databasePath: string;
  uploadDir: string;
  jwtSecret: string;
  accessTokenExpireMinutes: number;
  geminiApiKey: string;
  geminiModel: string;
  geminiEmbeddingModel: string;
  appUrl: string;
  nodeEnv: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT || 3000),
    databasePath: path.resolve(process.cwd(), process.env.DATABASE_PATH || './storage/lifeos.db'),
    uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './storage/uploads'),
    jwtSecret: process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
      ? process.env.JWT_SECRET.trim()
      : ephemeralSecret,
    accessTokenExpireMinutes: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 1440),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim(),
    geminiEmbeddingModel: (process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2').trim(),
    appUrl: (process.env.APP_URL || 'http://localhost:3000').trim(),
    nodeEnv: (process.env.NODE_ENV || 'development').trim(),
  };
}

export const config = loadConfig();
