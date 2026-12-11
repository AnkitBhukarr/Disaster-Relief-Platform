import { Router } from 'express';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { requireRole } from '../../middleware/auth.js';
import { emit, rooms } from '../../realtime/index.js';
import { forbidden, ok } from '../../utils/http.js';
import { seedDemoData } from '../../scripts/demoData.js';

export const adminRouter = Router();
adminRouter.use(requireRole('ADMIN'));

// Restores the demo dataset between pitch runs. Disabled unless ALLOW_DEMO_RESET=true.
adminRouter.post('/reset-demo', async (_req, res) => {
  if (!env.allowDemoReset) throw forbidden('Demo reset is disabled on this deployment');
  const summary = await seedDemoData();
  emit(rooms.public, 'demo:reset', { at: new Date() });
  ok(res, { reset: true, reports: summary.reports, tasks: summary.tasks, resources: summary.resources });
});

adminRouter.get('/system', (_req, res) => {
  ok(res, { dbState: mongoose.connection.readyState, demoResetEnabled: env.allowDemoReset, nodeEnv: env.nodeEnv });
});
