import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

// In-memory stores: fine for one instance (the Render free plan runs one). Counts reset on restart.
const MINUTE = 60 * 1000;
const MESSAGE = { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please wait and retry' } };

// ipKeyGenerator groups IPv6 addresses by subnet so one client can't rotate through its /64.
const ipKey = (req) => ipKeyGenerator(req.ip ?? '');
const loginEmail = (req) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 200);

// `enabled` lets tests build a live limiter; the app's own limiters are off when NODE_ENV=test.
export function makeLimiter({ windowMs, limit, enabled = !env.isTest, ...options }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => !enabled,
    message: MESSAGE,
    ...options,
  });
}

// Only failed logins count, so a room full of people sharing one IP can all sign in.
export function createLoginLimiters(options = {}) {
  return [
    // Password guessing against one account from one address.
    makeLimiter({
      windowMs: 15 * MINUTE,
      limit: 10,
      skipSuccessfulRequests: true,
      keyGenerator: (req) => `${ipKey(req)}|${loginEmail(req)}`,
      ...options,
    }),
    // Spraying many accounts from one address.
    makeLimiter({ windowMs: 15 * MINUTE, limit: 50, skipSuccessfulRequests: true, keyGenerator: ipKey, ...options }),
  ];
}

// General API budget: per signed-in user (must run after loadUser), otherwise per IP, so people
// behind one shared IP at a venue don't exhaust each other's budget.
export function createApiLimiter(options = {}) {
  return makeLimiter({
    windowMs: MINUTE,
    limit: 300,
    keyGenerator: (req) => (req.user ? `user:${req.user._id}` : `ip:${ipKey(req)}`),
    ...options,
  });
}

export const loginLimiter = createLoginLimiters();
export const apiLimiter = createApiLimiter();
export const reportCreateLimiter = makeLimiter({ windowMs: 10 * MINUTE, limit: 20 });
export const lookupLimiter = makeLimiter({ windowMs: MINUTE, limit: 30 });
