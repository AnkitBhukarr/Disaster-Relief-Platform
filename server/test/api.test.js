import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { io as ioClient } from 'socket.io-client';
import { AuditEvent, Report, Resource, Task } from '../src/models/index.js';
import { sampleReport, startTestServer } from './helpers.js';


let t;
before(async () => {
  t = await startTestServer();
});
after(async () => {
  await t.stop();
});

async function createVerifiedReport(coord, over = {}) {
  const created = await t.request().post('/api/reports').send(sampleReport(over));
  assert.equal(created.status, 201);
  const id = created.body.data.report.id;
  const r = await coord.patch(`/api/reports/${id}/review`).send({ status: 'VERIFIED' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id, referenceCode: created.body.data.referenceCode };
}

describe('auth', () => {
  it('rejects invalid credentials', async () => {
    const res = await t.request().post('/api/auth/login').send({ email: 'coordinator@demo.local', password: 'wrong' });
    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
  });

  it('never returns the password hash and sets an httpOnly cookie', async () => {
    const res = await t.request().post('/api/auth/login').send({ email: 'coordinator@demo.local', password: 'Demo@1234' });
    assert.equal(res.status, 200);
    assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
    assert.match(res.headers['set-cookie'][0], /HttpOnly/i);
  });

  it('rejects unauthenticated access to protected routes', async () => {
    for (const path of ['/api/auth/me', '/api/dashboard/summary', '/api/tasks/my', '/api/notifications', '/api/users']) {
      const res = await t.request().get(path);
      assert.equal(res.status, 401, path);
    }
  });
});

describe('RBAC', () => {
  it('reporter cannot verify or assign', async () => {
    const reporter = await t.login('reporter@demo.local');
    const report = await Report.findOne({ status: 'PENDING_REVIEW' });
    assert.equal((await reporter.patch(`/api/reports/${report._id}/review`).send({ status: 'VERIFIED' })).status, 403);
    const verified = await Report.findOne({ status: 'VERIFIED' });
    assert.equal((await reporter.patch(`/api/reports/${verified._id}/assign`).send({ openToAll: true })).status, 403);
  });

  it('only admins manage users', async () => {
    const coord = await t.login('coordinator@demo.local');
    assert.equal((await coord.get('/api/users')).status, 403);
    const admin = await t.login('admin@demo.local');
    assert.equal((await admin.get('/api/users')).status, 200);
  });

  it('ignores client-supplied status and actor fields on create', async () => {
    const res = await t.request().post('/api/reports').send({ ...sampleReport(), status: 'VERIFIED' });
    assert.equal(res.status, 400); // strict schema rejects unknown keys
  });
});

describe('report creation', () => {
  it('validates required fields and coordinates', async () => {
    const missing = await t.request().post('/api/reports').send({ category: 'WATER' });
    assert.equal(missing.status, 400);
    const badCoords = await t.request().post('/api/reports').send(sampleReport({ location: { type: 'Point', coordinates: [27.67, 175.12] } }));
    assert.equal(badCoords.status, 400);
    const badGeo = await t.request().post('/api/reports').send(sampleReport({ location: { type: 'Polygon', coordinates: [1, 2] } }));
    assert.equal(badGeo.status, 400);
  });

  it('defaults to PENDING_REVIEW with a server reference code, and can be looked up', async () => {
    const res = await t.request().post('/api/reports').send(sampleReport());
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'PENDING_REVIEW');
    assert.match(res.body.data.referenceCode, /^DR-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const lookup = await t.request().get(`/api/reports/lookup/${res.body.data.referenceCode}`);
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.data.report.isVerified, false);
    assert.equal(JSON.stringify(lookup.body).includes('99999'), false, 'lookup must not leak contact');
    const audit = await AuditEvent.findOne({ entityId: res.body.data.report.id, action: 'REPORT_CREATED' });
    assert.ok(audit);
  });
});

describe('privacy', () => {
  it('public list hides unverified reports, contact details and exact location', async () => {
    const res = await t.request().get('/api/reports?limit=50');
    assert.equal(res.status, 200);
    for (const r of res.body.data.items) {
      assert.ok(['VERIFIED', 'ASSIGNED', 'RESOLVED'].includes(r.status));
      assert.equal(r.contact, undefined);
      assert.equal(r.description, undefined);
      assert.equal(r.location.approximate, true);
    }
  });

  it('unverified report detail is not visible to the public', async () => {
    const pending = await Report.findOne({ status: 'PENDING_REVIEW' });
    assert.equal((await t.request().get(`/api/reports/${pending._id}`)).status, 404);
  });

  it('assigned responder sees contact only after accepting, when visibility allows', async () => {
    await t.reseed();
    const r1 = await t.login('responder1@demo.local');
    const task = await Task.findOne({ assignedTo: r1.user.id, status: 'ASSIGNED' });
    const beforeAccept = await r1.get(`/api/reports/${task.reportId}`);
    assert.equal(beforeAccept.body.data.report.contact, null);
    await r1.post(`/api/tasks/${task._id}/accept`).expect(200);
    const afterAccept = await r1.get(`/api/reports/${task.reportId}`);
    assert.ok(afterAccept.body.data.report.contact?.phone);
  });
});

describe('verification and assignment', () => {
  beforeEach(async () => t.reseed());

  it('coordinator verifies; invalid transitions are rejected with 409; audit is recorded', async () => {
    const coord = await t.login('coordinator@demo.local');
    const pending = await Report.findOne({ status: 'PENDING_REVIEW' });
    const res = await coord.patch(`/api/reports/${pending._id}/review`).send({
      status: 'VERIFIED',
      priorityCriteria: { threatToLife: true, peopleAtRisk: 12, timeSensitive: true },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.report.status, 'VERIFIED');
    assert.equal(res.body.data.report.verifiedBy.name, 'Kiran Coordinator');
    assert.ok(res.body.data.report.priorityScore > 0);
    const again = await coord.patch(`/api/reports/${pending._id}/review`).send({ status: 'PENDING_REVIEW' });
    assert.equal(again.status, 409);
    assert.ok(await AuditEvent.findOne({ entityId: pending._id, action: 'REPORT_VERIFIED' }));
  });

  it('requires a reason for NEEDS_INFO/REJECTED', async () => {
    const coord = await t.login('coordinator@demo.local');
    const pending = await Report.findOne({ status: 'PENDING_REVIEW' });
    assert.equal((await coord.patch(`/api/reports/${pending._id}/review`).send({ status: 'REJECTED' })).status, 400);
  });

  it('cannot assign an unverified report or to an inactive user; conflicting assignment rejected', async () => {
    const coord = await t.login('coordinator@demo.local');
    const admin = await t.login('admin@demo.local');
    const r2 = await t.login('responder2@demo.local');
    const pending = await Report.findOne({ status: 'PENDING_REVIEW' });
    assert.equal((await coord.patch(`/api/reports/${pending._id}/assign`).send({ responderId: r2.user.id })).status, 409);

    const verified = await Report.findOne({ status: 'VERIFIED' });
    await admin.patch(`/api/users/${r2.user.id}`).send({ isActive: false }).expect(200);
    assert.equal((await coord.patch(`/api/reports/${verified._id}/assign`).send({ responderId: r2.user.id })).status, 400);
    await admin.patch(`/api/users/${r2.user.id}`).send({ isActive: true }).expect(200);

    const ok = await coord.patch(`/api/reports/${verified._id}/assign`).send({ responderId: r2.user.id });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.report.status, 'ASSIGNED');
    const second = await coord.patch(`/api/reports/${verified._id}/assign`).send({ responderId: r2.user.id });
    assert.equal(second.status, 409);
  });

  it('assigned responder receives a notification', async () => {
    const coord = await t.login('coordinator@demo.local');
    const r2 = await t.login('responder2@demo.local');
    const verified = await Report.findOne({ status: 'VERIFIED' });
    await coord.patch(`/api/reports/${verified._id}/assign`).send({ responderId: r2.user.id }).expect(200);
    const n = await r2.get('/api/notifications');
    assert.ok(n.body.data.items.some((x) => x.type === 'TASK_ASSIGNED'));
  });
});

describe('task lifecycle', () => {
  beforeEach(async () => t.reseed());

  it('responder moves task ACCEPTED → EN_ROUTE → ON_SCENE → RESOLVED and report resolves', async () => {
    const r1 = await t.login('responder1@demo.local');
    const task = await Task.findOne({ assignedTo: r1.user.id, status: 'ASSIGNED' });
    await r1.post(`/api/tasks/${task._id}/accept`).expect(200);
    for (const status of ['EN_ROUTE', 'ON_SCENE']) await r1.patch(`/api/tasks/${task._id}/status`).send({ status }).expect(200);
    const done = await r1.patch(`/api/tasks/${task._id}/status`).send({ status: 'RESOLVED', note: 'Family moved to school shelter.' });
    assert.equal(done.status, 200);
    assert.equal((await Report.findById(task.reportId)).status, 'RESOLVED');
    assert.ok(await AuditEvent.findOne({ entityId: task._id, action: 'TASK_RESOLVED' }));
  });

  it('rejects invalid transitions', async () => {
    const r1 = await t.login('responder1@demo.local');
    const task = await Task.findOne({ assignedTo: r1.user.id, status: 'ASSIGNED' });
    assert.equal((await r1.patch(`/api/tasks/${task._id}/status`).send({ status: 'RESOLVED' })).status, 409);
  });

  it("responder cannot alter another responder's task or cancel", async () => {
    const r2 = await t.login('responder2@demo.local');
    const r1task = await Task.findOne({ status: 'ASSIGNED', assignedTo: { $ne: null } });
    assert.equal((await r2.patch(`/api/tasks/${r1task._id}/status`).send({ status: 'EN_ROUTE' })).status, 403);
    assert.equal((await r2.post(`/api/tasks/${r1task._id}/accept`)).status, 409);
    const own = await Task.findOne({ assignedTo: r2.user.id, status: 'EN_ROUTE' });
    assert.equal((await r2.patch(`/api/tasks/${own._id}/status`).send({ status: 'CANCELLED' })).status, 403);
  });

  it('cancelled task returns the report to VERIFIED for reassignment', async () => {
    const coord = await t.login('coordinator@demo.local');
    const task = await Task.findOne({ status: 'EN_ROUTE' });
    await coord.patch(`/api/tasks/${task._id}/status`).send({ status: 'CANCELLED', note: 'Handled by official rescue team' }).expect(200);
    assert.equal((await Report.findById(task.reportId)).status, 'VERIFIED');
  });

  it('double-claim: only one responder wins an open task', async () => {
    const coord = await t.login('coordinator@demo.local');
    const [a, b] = await Promise.all([t.login('responder1@demo.local'), t.login('responder2@demo.local')]);
    const verified = await Report.findOne({ status: 'VERIFIED' });
    const assigned = await coord.patch(`/api/reports/${verified._id}/assign`).send({ openToAll: true });
    assert.equal(assigned.status, 200);
    const taskId = assigned.body.data.task.id;
    const results = await Promise.all([a.post(`/api/tasks/${taskId}/accept`), b.post(`/api/tasks/${taskId}/accept`)]);
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [200, 409]);
  });
});

describe('resources', () => {
  beforeEach(async () => t.reseed());

  it('allocation cannot exceed stock or requested quantity; duplicates prevented; quantity never negative', async () => {
    const coord = await t.login('coordinator@demo.local');
    const ngo = await t.login('ngo@demo.local');
    const aid = await Resource.findOne({ itemName: 'First-aid kits' });
    const reqRes = await ngo.post('/api/resource-requests').send({
      itemName: 'First-aid kits', quantityNeeded: 100, unit: 'kits', destination: { type: 'Point', coordinates: [75.1, 27.6] },
    });
    assert.equal(reqRes.status, 201);
    const requestId = reqRes.body.data.request.id;
    const tooMuch = await coord.post('/api/allocations').send({ resourceId: String(aid._id), requestId, quantity: 13 });
    assert.equal(tooMuch.status, 409);
    const okAlloc = await coord.post('/api/allocations').send({ resourceId: String(aid._id), requestId, quantity: 12 });
    assert.equal(okAlloc.status, 201);
    assert.equal((await Resource.findById(aid._id)).quantityAvailable, 0);
    assert.equal((await Resource.findById(aid._id)).status, 'DEPLETED');
    const dup = await coord.post('/api/allocations').send({ resourceId: String(aid._id), requestId, quantity: 1 });
    assert.equal(dup.status, 409);
    const neg = await ngo.patch(`/api/resources/${aid._id}`).send({ quantityAvailable: -5 });
    assert.equal(neg.status, 400);
    // Cancel returns stock.
    await coord.patch(`/api/allocations/${okAlloc.body.data.allocation.id}/status`).send({ status: 'CANCELLED' }).expect(200);
    assert.equal((await Resource.findById(aid._id)).quantityAvailable, 12);
  });

  it('over-allocating the request is rejected', async () => {
    const coord = await t.login('coordinator@demo.local');
    const water = await Resource.findOne({ itemName: 'Drinking water' });
    const req = await coord.post('/api/resource-requests').send({ itemName: 'Water', quantityNeeded: 10, unit: 'litres', destination: { type: 'Point', coordinates: [75.1, 27.6] } });
    const r = await coord.post('/api/allocations').send({ resourceId: String(water._id), requestId: req.body.data.request.id, quantity: 11 });
    assert.equal(r.status, 409);
  });

  it("NGO cannot edit another organization's resource; reporter cannot create", async () => {
    const ngo = await t.login('ngo@demo.local');
    const blankets = await Resource.findOne({ itemName: 'Blankets' });
    assert.equal((await ngo.patch(`/api/resources/${blankets._id}`).send({ quantityAvailable: 1 })).status, 403);
    const reporter = await t.login('reporter@demo.local');
    assert.equal((await reporter.post('/api/resources').send({})).status, 403);
  });
});

describe('dashboard', () => {
  it('reflects database state', async () => {
    await t.reseed();
    const coord = await t.login('coordinator@demo.local');
    const before = (await coord.get('/api/dashboard/summary')).body.data.kpis.reportsReceived;
    await t.request().post('/api/reports').send(sampleReport()).expect(201);
    const after = (await coord.get('/api/dashboard/summary')).body.data.kpis.reportsReceived;
    assert.equal(after, before + 1);
    assert.equal(after, await Report.countDocuments());
  });
});

describe('realtime', () => {
  const connect = (cookie) =>
    new Promise((resolve, reject) => {
      const s = ioClient(t.url, { transports: ['websocket'], extraHeaders: cookie ? { cookie } : {}, forceNew: true });
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });
  const waitFor = (socket, event, ms = 3000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
      socket.once(event, (p) => {
        clearTimeout(timer);
        resolve(p);
      });
    });

  it('responder gets task:assigned live and coordinator gets task:statusChanged', async () => {
    await t.reseed();
    const coord = await t.login('coordinator@demo.local');
    const r2 = await t.login('responder2@demo.local');
    const [coordSock, r2Sock] = await Promise.all([connect(coord.cookie), connect(r2.cookie)]);
    try {
      const verified = await Report.findOne({ status: 'VERIFIED' });
      const assigned = waitFor(r2Sock, 'task:assigned');
      const res = await coord.patch(`/api/reports/${verified._id}/assign`).send({ responderId: r2.user.id });
      const payload = await assigned;
      assert.equal(payload.taskId, res.body.data.task.id);
      const changed = waitFor(coordSock, 'task:statusChanged');
      await r2.post(`/api/tasks/${payload.taskId}/accept`).expect(200);
      assert.equal((await changed).status, 'ACCEPTED');
    } finally {
      coordSock.close();
      r2Sock.close();
    }
  });

  it('unauthorized clients cannot join private report rooms', async () => {
    const anon = await connect();
    const reporter = await t.login('reporter@demo.local');
    const repSock = await connect(reporter.cookie);
    try {
      const rescue = await Report.findOne({ category: 'RESCUE' }); // not created by reporter
      const anonAck = await anon.emitWithAck('report:subscribe', { reportId: String(rescue._id) });
      assert.equal(anonAck.ok, false);
      const repAck = await repSock.emitWithAck('report:subscribe', { reportId: String(rescue._id) });
      assert.equal(repAck.ok, false);
      const own = await Report.findOne({ createdBy: reporter.user.id });
      assert.equal((await repSock.emitWithAck('report:subscribe', { reportId: String(own._id) })).ok, true);
    } finally {
      anon.close();
      repSock.close();
    }
  });

  it('anonymous reporter watching a reference code gets status updates', async () => {
    const coord = await t.login('coordinator@demo.local');
    const created = await t.request().post('/api/reports').send(sampleReport());
    const anon = await connect();
    try {
      assert.equal((await anon.emitWithAck('report:watch', { referenceCode: created.body.data.referenceCode })).ok, true);
      const update = waitFor(anon, 'report:updated');
      await coord.patch(`/api/reports/${created.body.data.report.id}/review`).send({ status: 'VERIFIED' }).expect(200);
      const p = await update;
      assert.equal(p.status, 'VERIFIED');
      assert.equal(p.contact, undefined);
    } finally {
      anon.close();
    }
  });
});

describe('uploads', () => {
  it('rejects non-image uploads regardless of filename', async () => {
    const res = await t
      .request()
      .post('/api/reports')
      .field('payload', JSON.stringify(sampleReport()))
      .attach('image', Buffer.from('<script>alert(1)</script>'), { filename: 'photo.jpg', contentType: 'image/jpeg' });
    assert.equal(res.status, 400);
  });

  it('stores a real PNG privately and only shows it to authorized users', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const res = await t.request().post('/api/reports').field('payload', JSON.stringify(sampleReport())).attach('image', png, 'x.png');
    assert.equal(res.status, 201);
    const id = res.body.data.report.id;
    assert.equal((await t.request().get(`/api/reports/${id}/images/0`)).status, 403);
    const coord = await t.login('coordinator@demo.local');
    const img = await coord.get(`/api/reports/${id}/images/0`);
    assert.equal(img.status, 200);
    assert.equal(img.headers['content-type'], 'image/png');
  });
});
