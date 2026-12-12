import 'dotenv/config';

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

// Number of reverse proxies in front of the app, used for Express's `trust proxy`. A hop count
// (not `true`) so clients can't fake their IP with X-Forwarded-For and dodge rate limits.
// "true" is accepted for older configs and means one hop.
export function parseTrustProxy(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === '' || v === 'false' || v === '0') return 0;
  if (v === 'true') return 1;
  if (/^\d+$/.test(v) && Number(v) <= 10) return Number(v);
  throw new Error(`TRUST_PROXY must be false or a hop count from 1 to 10 (got "${value}")`);
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

export const env = {
  nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT || 4000),
  mongoUri: required('MONGODB_URI', isProd ? undefined : 'mongodb://127.0.0.1:27017/disaster_relief'),
  // A dev-only fallback keeps local setup to one step; production must set a real secret.
  jwtSecret: required('JWT_SECRET', isProd ? undefined : 'dev-only-insecure-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  // On Render and Railway the host tells the app its own public URL, so CLIENT_ORIGIN can stay unset.
  clientOrigins: (
    process.env.CLIENT_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`) ||
    'http://localhost:5173'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cookieName: process.env.COOKIE_NAME || 'drp_session',
  // Use "none" when the client and API are on different domains in production (requires HTTPS).
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 5) * 1024 * 1024,
  allowDemoReset: process.env.ALLOW_DEMO_RESET === 'true',
  seedDemoIfEmpty: process.env.SEED_DEMO_IF_EMPTY === 'true',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  serveClient: process.env.SERVE_CLIENT === 'true',
  clientDist: process.env.CLIENT_DIST || '../client/dist',
  // Map tile hosts allowed by the Content-Security-Policy when the API serves the client.
  tileHosts: (process.env.TILE_HOSTS || 'https://tile.openstreetmap.org').split(',').map((s) => s.trim()).filter(Boolean),
};

if (isProd && env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production');
}
