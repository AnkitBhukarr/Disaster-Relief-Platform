import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { userFromToken } from '../middleware/auth.js';
import { Report, Task } from '../models/index.js';
import { STAFF_ROLES } from '../constants.js';
import mongoose from 'mongoose';

let io = null;

export const rooms = {
  user: (id) => `user:${id}`,
  role: (role) => `role:${role}`,
  org: (id) => `org:${id}`,
  report: (id) => `report:${id}`,
  // Anonymous reporters who know a reference code get status-only updates here.
  referenceWatch: (id) => `refwatch:${id}`,
  public: 'public',
};

function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const i = p.indexOf('=');
        return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
      }),
  );
}

export async function canViewReportRoom(user, reportId) {
  if (!user || !mongoose.isValidObjectId(reportId)) return false;
  if (STAFF_ROLES.includes(user.role)) return true;
  const report = await Report.findById(reportId).select('createdBy');
  if (!report) return false;
  if (report.createdBy && String(report.createdBy) === String(user._id)) return true;
  return !!(await Task.exists({ reportId, assignedTo: user._id }));
}

export function initRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.clientOrigins, credentials: true },
  });

  io.use(async (socket, next) => {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    socket.data.user = await userFromToken(cookies[env.cookieName]);
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(rooms.public);
    // Server decides room membership from the authenticated identity only.
    if (user) {
      socket.join(rooms.user(user._id));
      socket.join(rooms.role(user.role));
      const orgId = user.organizationId?._id ?? user.organizationId;
      if (orgId) socket.join(rooms.org(orgId));
    }

    socket.on('report:subscribe', async ({ reportId } = {}, ack) => {
      const allowed = await canViewReportRoom(user, reportId);
      if (allowed) socket.join(rooms.report(reportId));
      ack?.({ ok: allowed });
    });

    socket.on('report:unsubscribe', ({ reportId } = {}) => socket.leave(rooms.report(reportId)));

    socket.on('report:watch', async ({ referenceCode } = {}, ack) => {
      if (typeof referenceCode !== 'string' || referenceCode.length > 20) return ack?.({ ok: false });
      const report = await Report.findOne({ referenceCode: referenceCode.toUpperCase() }).select('_id');
      if (report) socket.join(rooms.referenceWatch(report._id));
      ack?.({ ok: !!report });
    });
  });

  return io;
}

export function emit(roomList, event, payload) {
  if (!io) return;
  const list = (Array.isArray(roomList) ? roomList : [roomList]).filter(Boolean);
  if (!list.length) return;
  io.to(list).emit(event, payload);
}

export function closeRealtime() {
  return new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));
}
