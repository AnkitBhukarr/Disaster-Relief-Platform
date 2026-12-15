// End-to-end smoke test of the core demo loop against any running server, local or deployed:
//
//   npm run smoke -- https://your-app.onrender.com
//   npm run smoke                      (defaults to http://localhost:4000)
//
// anonymous report with photo → status lookup → coordinator verifies and assigns → responder
// accepts, en route, on scene (each update checked over Socket.IO) → coordinator resolves.
// It also checks photo privacy and whether TRUST_PROXY is set right. Needs the demo accounts
// (seeded with SEED_DEMO_IF_EMPTY or `npm run seed`). It adds one clearly labelled report.
//
// Environment overrides: SMOKE_PASSWORD, SMOKE_COORDINATOR, SMOKE_RESPONDER.
import { io } from 'socket.io-client';

const BASE = (process.argv[2] || process.env.SMOKE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const PASSWORD = process.env.SMOKE_PASSWORD || 'Demo@1234';
const COORDINATOR = process.env.SMOKE_COORDINATOR || 'coordinator@demo.local';
const RESPONDER = process.env.SMOKE_RESPONDER || 'responder1@demo.local';
const COOKIE_NAME = 'drp_session';
// A sleeping free-tier instance can take about a minute to wake up.
const WAKE_TIMEOUT_MS = 120_000;
const EVENT_TIMEOUT_MS = 15_000;
const SPOOFED_IP = '203.0.113.77'; // documentation range, never a real client

// 1×1 PNG, checked byte-for-byte after the round trip through GridFS.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(BASE);
const warnings = [];
const sockets = [];
let step = 0;

class SmokeFailure extends Error {}
// Thrown after a failed check has been printed, to stop the run without printing it twice.
class ReportedFailure extends Error {}

function assert(condition, message) {
  if (!condition) throw new SmokeFailure(message);
}

async function check(name, fn) {
  step += 1;
  const started = Date.now();
  try {
    const result = await fn();
    console.log(`  ok ${String(step).padStart(2)}  ${name} (${Date.now() - started} ms)`);
    return result;
  } catch (err) {
    console.error(`FAIL ${String(step).padStart(2)}  ${name}\n        ${err.message}`);
    // No process.exit(): on Windows it can crash Node while sockets are still closing.
    throw new ReportedFailure();
  }
}

function warn(message) {
  warnings.push(message);
  console.log(`  !!      ${message}`);
}

async function request(method, path, { cookie, body, form, headers = {}, timeout = 20_000 } = {}) {
  const init = { method, headers: { ...headers }, signal: AbortSignal.timeout(timeout) };
  if (cookie) init.headers.cookie = cookie;
  if (form) init.body = form;
  else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, init);
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, type, data, headers: res.headers };
}

function expectStatus(res, status, what) {
  const detail = res.data?.error ? ` ${res.data.error.code}: ${res.data.error.message}` : '';
  assert(res.status === status, `${what}: expected HTTP ${status}, got ${res.status}${detail}`);
}

async function login(email) {
  const res = await request('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  expectStatus(res, 200, `login as ${email}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));
  assert(cookie, `login as ${email} did not set the ${COOKIE_NAME} cookie`);
  return { cookie, user: res.data.data.user };
}

function connectSocket(cookie) {
  const socket = io(BASE, { extraHeaders: { cookie }, reconnection: false, timeout: EVENT_TIMEOUT_MS });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => reject(new SmokeFailure(`Socket.IO connection failed: ${err.message}`)));
  });
}

// Start listening before the action that triggers the event, then await the returned promise.
function nextEvent(socket, event, matches) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new SmokeFailure(`no "${event}" event within ${EVENT_TIMEOUT_MS / 1000} s`));
    }, EVENT_TIMEOUT_MS);
    function handler(payload) {
      if (!matches(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

async function cleanup() {
  for (const s of sockets) s.close();
}

const isPrivateIp = (ip = '') =>
  /^(::ffff:)?(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1' || /^f[cd]/i.test(ip);

async function main() {
  console.log(`ReliefLink smoke test against ${BASE}\n`);

  const health = await check('API is up and the database is connected', async () => {
    const deadline = Date.now() + WAKE_TIMEOUT_MS;
    let last = 'no response';
    while (Date.now() < deadline) {
      try {
        const res = await request('GET', '/api/health', { timeout: 30_000 });
        if (res.status === 200 && res.data?.data?.db === 'up') return res.data.data;
        last = `HTTP ${res.status} ${JSON.stringify(res.data?.data ?? {})}`;
      } catch (err) {
        last = err.message;
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new SmokeFailure(`not healthy after ${WAKE_TIMEOUT_MS / 1000} s (${last})`);
  });

  const hops = health.proxyHops;
  const hopsNote = typeof hops === 'number' ? ` (${hops} ${hops === 1 ? 'proxy' : 'proxies'} in front)` : '';
  await check(`TRUST_PROXY: server sees this machine as ${health.clientIp}${hopsNote}`, async () => {
    const spoofed = await request('GET', '/api/health', { headers: { 'x-forwarded-for': SPOOFED_IP } });
    assert(
      spoofed.data?.data?.clientIp !== SPOOFED_IP,
      `TRUST_PROXY is too high: a client can fake its IP with X-Forwarded-For and dodge rate limits. ` +
        `Set it to ${typeof hops === 'number' ? hops : 'one less'} and redeploy.`,
    );
    if (typeof hops === 'number' && typeof health.trustProxy === 'number') {
      // Every visitor would get a proxy's address, so they would all share one rate limit.
      // (A proxy on this machine's own network that adds X-Forwarded-For would also raise `hops`.)
      assert(
        health.trustProxy >= hops,
        `TRUST_PROXY is ${health.trustProxy} but requests pass through ${hops} proxies, so all visitors ` +
          `share one rate limit. Set TRUST_PROXY=${hops} and redeploy.`,
      );
    } else if (!isLocal && isPrivateIp(health.clientIp)) {
      warn(`TRUST_PROXY looks too low: ${health.clientIp} is a proxy address, so all visitors share one rate limit. Raise it by one and redeploy.`);
    }
  });

  await check('web app is served from the same origin', async () => {
    const res = await request('GET', '/');
    if (res.status === 200 && res.type.includes('text/html')) {
      const policy = res.headers.get('referrer-policy') || '';
      assert(!/^(no-referrer|same-origin)$/i.test(policy.trim()), `Referrer-Policy is "${policy}", so OpenStreetMap will block the map tiles`);
      return;
    }
    if (isLocal) warn(`GET / returned HTTP ${res.status}: the client is not served here (fine with "npm run dev"; deployments need SERVE_CLIENT=true)`);
    else throw new SmokeFailure(`GET / returned HTTP ${res.status}; set SERVE_CLIENT=true and build the client`);
  });

  const meta = await check('report categories load', async () => {
    const res = await request('GET', '/api/meta');
    expectStatus(res, 200, 'GET /api/meta');
    assert(res.data.data.categories?.length, 'no categories returned');
    return res.data.data;
  });

  const created = await check('anonymous report with a photo is accepted as UNVERIFIED', async () => {
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const payload = {
      category: meta.categories.includes('WATER') ? 'WATER' : meta.categories[0],
      title: `Smoke test ${stamp}`,
      description: 'Automated smoke test of the demo loop. Safe to ignore.',
      urgency: 'MEDIUM',
      location: { type: 'Point', coordinates: [75.1205, 27.6712] },
      locationLabel: 'Smoke test location',
      contactName: 'Smoke test',
      contactPhone: '+91 90000 00000',
      contactVisibility: 'COORDINATORS_ONLY',
    };
    const form = new FormData();
    form.append('payload', JSON.stringify(payload));
    form.append('image', new Blob([PNG], { type: 'image/png' }), 'smoke.png');
    const res = await request('POST', '/api/reports', { form });
    expectStatus(res, 201, 'POST /api/reports');
    const { referenceCode, status, report } = res.data.data;
    assert(status === 'PENDING_REVIEW', `new report status is ${status}, expected PENDING_REVIEW`);
    assert(/^DR-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(referenceCode), `unexpected reference code ${referenceCode}`);
    return { id: report.id, referenceCode };
  });

  await check(`status lookup by reference ${created.referenceCode} hides contact details`, async () => {
    const res = await request('GET', `/api/reports/lookup/${created.referenceCode}`);
    expectStatus(res, 200, 'reference lookup');
    const r = res.data.data.report;
    assert(r.status === 'PENDING_REVIEW' && r.isVerified === false, `lookup shows ${r.status}, verified=${r.isVerified}`);
    const text = JSON.stringify(res.data);
    assert(!text.includes('90000 00000') && !text.includes('contactName'), 'lookup leaked contact details');
  });

  await check('photo is private to anonymous visitors', async () => {
    const res = await request('GET', `/api/reports/${created.id}/images/0`);
    expectStatus(res, 403, 'anonymous photo request');
  });

  const coordinator = await check(`coordinator signs in (${COORDINATOR})`, () => login(COORDINATOR));

  await check('coordinator can view the photo (stored in GridFS)', async () => {
    const res = await request('GET', `/api/reports/${created.id}/images/0`, { cookie: coordinator.cookie });
    expectStatus(res, 200, 'coordinator photo request');
    assert(res.type === 'image/png', `photo content type is ${res.type}`);
    assert(Buffer.isBuffer(res.data) && res.data.equals(PNG), 'photo bytes differ from the upload');
  });

  const responder = await check(`responder signs in (${RESPONDER})`, () => login(RESPONDER));

  const [coordSocket, responderSocket] = await check('both connect to Socket.IO with their session cookie', () =>
    Promise.all([connectSocket(coordinator.cookie), connectSocket(responder.cookie)]),
  );

  await check('coordinator verifies the report', async () => {
    const res = await request('PATCH', `/api/reports/${created.id}/review`, {
      cookie: coordinator.cookie,
      body: { status: 'VERIFIED', note: 'Smoke test verification', priorityCriteria: { timeSensitive: true, peopleAtRisk: 5 } },
    });
    expectStatus(res, 200, 'verify');
    assert(res.data.data.report.status === 'VERIFIED', `status is ${res.data.data.report.status}`);
  });

  const task = await check('coordinator assigns it; responder gets task:assigned live', async () => {
    const assigned = nextEvent(responderSocket, 'task:assigned', (p) => p.reportId === created.id);
    const res = await request('PATCH', `/api/reports/${created.id}/assign`, {
      cookie: coordinator.cookie,
      body: { responderId: responder.user.id, note: 'Smoke test assignment' },
    });
    expectStatus(res, 200, 'assign');
    await assigned;
    return res.data.data.task;
  });

  async function responderMoves(status, path, body) {
    const seen = nextEvent(coordSocket, 'task:statusChanged', (p) => p.taskId === task.id && p.status === status);
    const res = await request(path ? 'POST' : 'PATCH', path ?? `/api/tasks/${task.id}/status`, { cookie: responder.cookie, body });
    expectStatus(res, 200, `task → ${status}`);
    assert(res.data.data.task.status === status, `task status is ${res.data.data.task.status}`);
    await seen;
  }

  await check('responder accepts; coordinator sees it live', () => responderMoves('ACCEPTED', `/api/tasks/${task.id}/accept`));
  await check('responder is en route; coordinator sees it live', () => responderMoves('EN_ROUTE', null, { status: 'EN_ROUTE', note: 'Smoke test' }));
  await check('responder is on scene; coordinator sees it live', () => responderMoves('ON_SCENE', null, { status: 'ON_SCENE', note: 'Smoke test' }));

  await check('coordinator resolves the task; report becomes RESOLVED', async () => {
    const res = await request('PATCH', `/api/tasks/${task.id}/status`, {
      cookie: coordinator.cookie,
      body: { status: 'RESOLVED', note: 'Smoke test complete' },
    });
    expectStatus(res, 200, 'resolve');
    const lookup = await request('GET', `/api/reports/lookup/${created.referenceCode}`);
    expectStatus(lookup, 200, 'reference lookup');
    assert(lookup.data.data.report.status === 'RESOLVED', `public status is ${lookup.data.data.report.status}`);
  });

  await check('dashboard counts come from the database', async () => {
    const res = await request('GET', '/api/dashboard/summary', { cookie: coordinator.cookie });
    expectStatus(res, 200, 'dashboard');
    assert(res.data.data.kpis.resolved >= 1, 'dashboard shows no resolved reports');
  });

  await check('the audit trail records each step', async () => {
    const res = await request('GET', `/api/reports/${created.id}/history`, { cookie: coordinator.cookie });
    expectStatus(res, 200, 'report history');
    const { items } = res.data.data;
    assert(items.length >= 4, `only ${items.length} audit events for the report`);
  });

  await check('both sign out', async () => {
    for (const who of [coordinator, responder]) expectStatus(await request('POST', '/api/auth/logout', { cookie: who.cookie }), 200, 'logout');
  });

  console.log(`\nAll ${step} checks passed${warnings.length ? ` with ${warnings.length} warning(s)` : ''}. Smoke report: ${created.referenceCode}`);
}

try {
  await main();
} catch (err) {
  if (!(err instanceof ReportedFailure)) console.error(err);
  process.exitCode = 1;
} finally {
  await cleanup();
}
