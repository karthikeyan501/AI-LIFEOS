import type Database from 'better-sqlite3';
import { Router } from 'express';
import {
  getAnalyticsOverview,
  getMonthlyAnalytics,
  getWeeklyAnalytics,
} from '../services/analytics.ts';

export function createAnalyticsRouter(db: Database.Database) {
  const router = Router();

  router.get('/overview', (req, res) => {
    res.json(getAnalyticsOverview(db, req.user!.id));
  });

  router.get('/weekly', (req, res) => {
    res.json(getWeeklyAnalytics(db, req.user!.id));
  });

  router.get('/monthly', (req, res) => {
    res.json(getMonthlyAnalytics(db, req.user!.id));
  });

  return router;
}
