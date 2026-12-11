import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

const make = (windowMs, limit) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please wait and retry' } },
  });

export const loginLimiter = make(15 * 60 * 1000, 20);
export const reportCreateLimiter = make(10 * 60 * 1000, 20);
export const lookupLimiter = make(60 * 1000, 30);
export const apiLimiter = make(60 * 1000, 300);
