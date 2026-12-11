import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { User } from '../../models/index.js';
import { loginLimiter } from '../../middleware/rateLimit.js';
import { requireAuth, sessionCookieOptions, signSession } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, unauthorized } from '../../utils/http.js';

export const authRouter = Router();

// Constant-time-ish comparison against a dummy hash when the user does not exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});

authRouter.post('/login', loginLimiter, validate({ body: loginSchema }), async (req, res) => {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+passwordHash').populate('organizationId', 'name isVerified');
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid || !user.isActive) throw unauthorized('Invalid email or password');
  user.lastLoginAt = new Date();
  await user.save();
  res.cookie(env.cookieName, signSession(user), sessionCookieOptions());
  ok(res, { user: user.toSafeJSON() });
});

authRouter.post('/logout', requireAuth, (_req, res) => {
  const { maxAge, ...opts } = sessionCookieOptions();
  res.clearCookie(env.cookieName, opts);
  ok(res, { loggedOut: true });
});

// Non-failing variant for the client's startup check: returns user: null when signed out.
authRouter.get('/session', (req, res) => {
  ok(res, { user: req.user ? req.user.toSafeJSON() : null });
});

authRouter.get('/me', requireAuth, (req, res) => {
  ok(res, { user: req.user.toSafeJSON() });
});
