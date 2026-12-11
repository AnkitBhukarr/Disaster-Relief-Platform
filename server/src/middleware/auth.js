import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { forbidden, unauthorized } from '../utils/http.js';

export function signSession(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  path: '/',
  maxAge: 8 * 60 * 60 * 1000,
});

// Resolves the user from the session token. Role always comes from the database, never the token
// or the client, so role changes and deactivation take effect immediately.
export async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const user = await User.findById(payload.sub).populate('organizationId', 'name isVerified');
    if (!user || !user.isActive) return null;
    return user;
  } catch {
    return null;
  }
}

export async function loadUser(req, _res, next) {
  req.user = await userFromToken(req.cookies?.[env.cookieName]);
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

export const orgIdOf = (user) => user?.organizationId?._id ?? user?.organizationId ?? null;
