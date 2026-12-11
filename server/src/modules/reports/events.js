import { SOCKET_EVENTS } from '../../constants.js';
import { emit, rooms } from '../../realtime/index.js';
import { serializeStatusOnly } from './serialize.js';

const STAFF_ROOMS = [rooms.role('COORDINATOR'), rooms.role('ADMIN')];

// Clients treat events as "something changed" signals and refetch over REST, which applies the
// full privacy filter. Payloads here therefore carry only status-level fields.
export function broadcastReportCreated(report) {
  emit(STAFF_ROOMS, SOCKET_EVENTS.REPORT_CREATED, serializeStatusOnly(report));
}

export function broadcastReportUpdated(report, { taskStatus, publicChange = false } = {}) {
  const payload = serializeStatusOnly(report, taskStatus);
  const targets = [...STAFF_ROOMS, rooms.report(report._id), rooms.referenceWatch(report._id)];
  if (report.createdBy) targets.push(rooms.user(report.createdBy._id ?? report.createdBy));
  if (report.assignedTo) targets.push(rooms.user(report.assignedTo._id ?? report.assignedTo));
  emit(targets, SOCKET_EVENTS.REPORT_UPDATED, payload);
  // Verified reports appear on the public map, so let every viewer know to refresh.
  if (publicChange) emit(rooms.public, SOCKET_EVENTS.REPORT_UPDATED, { id: payload.id, status: payload.status, public: true });
}
