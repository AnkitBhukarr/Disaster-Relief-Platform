import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { adminRouter } from './modules/admin/routes.js';
import { auditRouter } from './modules/audit/routes.js';
import { authRouter } from './modules/auth/routes.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { reportsRouter } from './modules/reports/routes.js';
import { allocationsRouter, resourceRequestsRouter, resourcesRouter } from './modules/resources/routes.js';
import { tasksRouter } from './modules/tasks/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { CATEGORIES, CONTACT_VISIBILITY, URGENCY } from './constants.js';
import { ok } from './utils/http.js';

export function createApp() {
  const app = express();
  if (env.trustProxy) app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      // OpenStreetMap blocks map tiles requested without a Referer, and Helmet's default is
      // no-referrer. This sends other sites our origin only, never the page path.
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', ...env.tileHosts],
          'connect-src': ["'self'", 'ws:', 'wss:'],
          'upgrade-insecure-requests': env.isProd ? [] : null,
        },
      },
    }),
  );
  app.use(cors({ origin: env.clientOrigins, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Not rate limited: the host's health checks must never get a 429. `clientIp` is the caller's
  // own address as the server sees it. Each proxy in front of the app adds one X-Forwarded-For
  // entry, so for a caller that sends none (like `npm run smoke`) `proxyHops` is the right
  // TRUST_PROXY value; the smoke test compares it with `trustProxy`.
  app.get('/api/health', (req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    const forwarded = req.get('x-forwarded-for');
    const proxyHops = forwarded ? forwarded.split(',').filter((entry) => entry.trim()).length : 0;
    res.status(dbUp ? 200 : 503).json({
      success: dbUp,
      data: {
        status: dbUp ? 'ok' : 'degraded',
        db: dbUp ? 'up' : 'down',
        time: new Date(),
        clientIp: req.ip,
        proxyHops,
        trustProxy: env.trustProxy,
      },
    });
  });

  // The user is loaded first so the API budget can be per signed-in user rather than per IP.
  app.use('/api', loadUser, apiLimiter);

  app.get('/api/meta', (_req, res) => ok(res, { categories: CATEGORIES, urgency: URGENCY, contactVisibility: CONTACT_VISIBILITY }));

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/resources', resourcesRouter);
  app.use('/api/resource-requests', resourceRequestsRouter);
  app.use('/api/allocations', allocationsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', notFoundHandler);

  // Optional: serve the built React app from the same origin (simplest deployment, no cross-site cookies).
  const clientDist = path.resolve(env.clientDist);
  if (env.serveClient && fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/|\/socket\.io\/).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
