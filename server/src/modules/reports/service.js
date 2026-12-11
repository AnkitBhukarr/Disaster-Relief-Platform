import mongoose from 'mongoose';
import { ACTIVE_TASK_STATUSES, ASSIGNABLE_ROLES, PUBLIC_REPORT_STATUSES, REVIEW_TRANSITIONS, SOCKET_EVENTS, STAFF_ROLES } from '../../constants.js';
import { Report, Task, User } from '../../models/index.js';
import { emit, rooms } from '../../realtime/index.js';
import { badRequest, conflict, forbidden, invalidTransition, notFound } from '../../utils/http.js';
import { sameId } from '../../utils/ids.js';
import { generateReferenceCode } from '../../utils/referenceCode.js';
import { recordAudit } from '../audit/service.js';
import { notify } from '../notifications/service.js';
import { broadcastReportCreated, broadcastReportUpdated } from './events.js';
import { computePriority } from './priority.js';

export const REPORT_POPULATE = [
  { path: 'createdBy', select: 'name role' },
  { path: 'assignedTo', select: 'name role' },
  { path: 'verifiedBy', select: 'name role' },
  { path: 'reviewedBy', select: 'name role' },
  { path: 'internalNotes.authorId', select: 'name role' },
];

export async function createReport(input, actor, imageNames = []) {
  let report;
  // Retry on the (very unlikely) reference-code collision.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      report = await Report.create({
        ...input,
        images: imageNames,
        referenceCode: generateReferenceCode(),
        createdBy: actor?._id ?? null,
        status: 'PENDING_REVIEW',
      });
      break;
    } catch (err) {
      if (err?.code === 11000 && err.keyPattern?.referenceCode) continue;
      throw err;
    }
  }
  await recordAudit({
    actor,
    entityType: 'Report',
    entityId: report._id,
    action: 'REPORT_CREATED',
    summary: `New ${report.category} report ${report.referenceCode} (${report.urgency})`,
    after: { status: report.status, urgency: report.urgency, category: report.category },
  });
  broadcastReportCreated(report);
  const coordinators = await User.find({ role: { $in: STAFF_ROLES }, isActive: true }).select('_id');
  if (['HIGH', 'CRITICAL'].includes(report.urgency)) {
    await notify(
      coordinators.map((c) => c._id),
      {
        type: 'REPORT_CREATED',
        title: `New ${report.urgency} report awaiting review`,
        body: `${report.referenceCode}: ${report.title}`,
        relatedEntityType: 'Report',
        relatedEntityId: report._id,
      },
    );
  }
  return report;
}

export async function findTaskForUser(reportId, user) {
  if (!user) return null;
  return Task.findOne({ reportId, assignedTo: user._id }).sort({ createdAt: -1 });
}

export async function loadReportForUser(id, user) {
  const report = await Report.findById(id).populate(REPORT_POPULATE);
  if (!report) throw notFound('Report not found');
  const task = await findTaskForUser(report._id, user);
  return { report, task };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildListFilter(query, user) {
  const isStaff = user && STAFF_ROLES.includes(user.role);
  const filter = {};
  if (query.scope === 'mine') {
    if (!user) throw forbidden('Sign in to see your reports');
    filter.createdBy = user._id;
  } else if (!isStaff) {
    filter.status = { $in: PUBLIC_REPORT_STATUSES };
  }
  if (query.status?.length) {
    const wanted = query.status;
    filter.status = filter.status?.$in && query.scope !== 'mine'
      ? { $in: wanted.filter((s) => PUBLIC_REPORT_STATUSES.includes(s)) }
      : { $in: wanted };
  }
  if (query.category?.length) filter.category = { $in: query.category };
  if (query.urgency?.length) filter.urgency = { $in: query.urgency };
  if (query.bbox) {
    const [minLng, minLat, maxLng, maxLat] = query.bbox;
    filter.location = { $geoWithin: { $box: [[minLng, minLat], [maxLng, maxLat]] } };
  }
  if (query.q && isStaff) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ title: rx }, { description: rx }, { referenceCode: rx }, { locationLabel: rx }];
  }
  return filter;
}

export function sortFor(sort) {
  if (sort === 'oldest') return { createdAt: 1 };
  if (sort === 'priority') return { priorityScore: -1, urgencyRank: -1, createdAt: -1 };
  if (sort === 'urgency') return { urgencyRank: -1, createdAt: -1 };
  return { createdAt: -1 };
}

export async function reviewReport(id, body, actor) {
  const report = await Report.findById(id);
  if (!report) throw notFound('Report not found');
  const before = { status: report.status, priorityScore: report.priorityScore ?? null };
  const update = { reviewedBy: actor._id, reviewedAt: new Date() };
  const unset = {};

  if (body.status && body.status !== report.status) {
    if (!REVIEW_TRANSITIONS[report.status]?.includes(body.status)) throw invalidTransition(report.status, body.status);
    update.status = body.status;
    if (body.status === 'VERIFIED') {
      update.verifiedBy = actor._id;
      update.verifiedAt = new Date();
    } else {
      unset.verifiedBy = 1;
      unset.verifiedAt = 1;
    }
    if (body.status === 'DUPLICATE') {
      if (!body.duplicateOf) throw badRequest('duplicateOf is required when marking a duplicate');
      if (String(body.duplicateOf) === String(report._id)) throw badRequest('A report cannot duplicate itself');
      if (!(await Report.exists({ _id: body.duplicateOf }))) throw badRequest('duplicateOf report not found');
      update.duplicateOf = body.duplicateOf;
    } else {
      unset.duplicateOf = 1;
    }
    if (['NEEDS_INFO', 'REJECTED', 'DUPLICATE'].includes(body.status)) {
      if (!body.reason) throw badRequest('A reason is required for this status');
      update.reviewReason = body.reason;
    } else {
      unset.reviewReason = 1;
    }
  } else if (body.status === undefined && !body.priorityCriteria && !body.note) {
    throw badRequest('Nothing to update');
  }

  if (body.priorityCriteria) {
    const { score } = computePriority(report.urgency, body.priorityCriteria);
    update.priorityCriteria = body.priorityCriteria;
    update.priorityScore = score;
  }

  const ops = { $set: update };
  if (Object.keys(unset).length) ops.$unset = unset;
  if (body.note) ops.$push = { internalNotes: { authorId: actor._id, text: body.note, createdAt: new Date() } };

  // Conditional update: fails if someone else changed the status in the meantime.
  const updated = await Report.findOneAndUpdate({ _id: report._id, status: report.status }, ops, { new: true });
  if (!updated) throw conflict('This report was changed by someone else. Refresh and try again.');

  const statusChanged = before.status !== updated.status;
  await recordAudit({
    actor,
    entityType: 'Report',
    entityId: updated._id,
    action: statusChanged ? `REPORT_${updated.status}` : 'REPORT_REVIEWED',
    summary: statusChanged
      ? `${updated.referenceCode}: ${before.status} → ${updated.status}${body.reason ? ` (${body.reason})` : ''}`
      : `${updated.referenceCode}: review details updated`,
    before,
    after: { status: updated.status, priorityScore: updated.priorityScore ?? null },
  });

  if (statusChanged && updated.createdBy) {
    await notify([updated.createdBy], {
      type: 'REPORT_STATUS',
      title: `Your report ${updated.referenceCode} is now ${updated.status.replace('_', ' ').toLowerCase()}`,
      body: updated.reviewReason || undefined,
      relatedEntityType: 'Report',
      relatedEntityId: updated._id,
    });
  }
  broadcastReportUpdated(updated, {
    publicChange: statusChanged && (PUBLIC_REPORT_STATUSES.includes(updated.status) || PUBLIC_REPORT_STATUSES.includes(before.status)),
  });
  return updated;
}

export async function assignReport(id, { responderId, openToAll, note }, actor) {
  const report = await Report.findById(id);
  if (!report) throw notFound('Report not found');
  if (report.status !== 'VERIFIED') {
    throw conflict(report.status === 'ASSIGNED' ? 'Report already has an active assignment' : 'Only verified reports can be assigned', {
      status: report.status,
    });
  }
  let responder = null;
  if (!openToAll) {
    responder = await User.findById(responderId);
    if (!responder || !ASSIGNABLE_ROLES.includes(responder.role)) throw badRequest('Assignee must be a responder or NGO user');
    if (!responder.isActive) throw badRequest('Cannot assign to an inactive user');
  }
  if (await Task.exists({ reportId: report._id, status: { $in: ACTIVE_TASK_STATUSES } })) {
    throw conflict('Report already has an active task');
  }

  // Claim the report first with a conditional update so two coordinators cannot both assign it.
  const taskId = new mongoose.Types.ObjectId();
  const claimed = await Report.findOneAndUpdate(
    { _id: report._id, status: 'VERIFIED' },
    {
      $set: {
        status: 'ASSIGNED',
        activeTaskId: taskId,
        assignedTo: responder?._id ?? null,
        assignedOrganizationId: responder?.organizationId ?? null,
      },
    },
    { new: true },
  );
  if (!claimed) throw conflict('Report was assigned by someone else. Refresh and try again.');

  let task;
  try {
    task = await Task.create({
      _id: taskId,
      reportId: report._id,
      assignedTo: responder?._id ?? null,
      organizationId: responder?.organizationId ?? undefined,
      assignedBy: actor._id,
      status: 'ASSIGNED',
      notes: note ? [{ authorId: actor._id, authorRole: actor.role, status: 'ASSIGNED', text: note }] : [],
    });
  } catch (err) {
    await Report.updateOne({ _id: report._id, activeTaskId: taskId }, { $set: { status: 'VERIFIED' }, $unset: { activeTaskId: 1, assignedTo: 1, assignedOrganizationId: 1 } });
    throw err;
  }

  await recordAudit({
    actor,
    entityType: 'Report',
    entityId: report._id,
    action: 'REPORT_ASSIGNED',
    summary: responder
      ? `${report.referenceCode} assigned to ${responder.name}`
      : `${report.referenceCode} opened for any available responder`,
    before: { status: 'VERIFIED' },
    after: { status: 'ASSIGNED', taskId: String(task._id), assignedTo: responder ? String(responder._id) : null },
  });

  const payload = { taskId: String(task._id), reportId: String(report._id), referenceCode: report.referenceCode, status: task.status, open: !responder };
  const staffRooms = [rooms.role('COORDINATOR'), rooms.role('ADMIN')];
  if (responder) {
    emit([rooms.user(responder._id), ...staffRooms], SOCKET_EVENTS.TASK_ASSIGNED, payload);
    await notify([responder._id], {
      type: 'TASK_ASSIGNED',
      title: `New task: ${report.title}`,
      body: `${report.category} · ${report.urgency} · ${report.locationLabel || report.referenceCode}`,
      relatedEntityType: 'Task',
      relatedEntityId: task._id,
    });
  } else {
    emit([rooms.role('RESPONDER'), rooms.role('NGO'), ...staffRooms], SOCKET_EVENTS.TASK_ASSIGNED, payload);
  }
  broadcastReportUpdated(claimed, { taskStatus: task.status, publicChange: true });
  return { report: claimed, task };
}

export async function addInternalNote(id, text, actor) {
  const updated = await Report.findByIdAndUpdate(
    id,
    { $push: { internalNotes: { authorId: actor._id, text, createdAt: new Date() } } },
    { new: true },
  );
  if (!updated) throw notFound('Report not found');
  await recordAudit({ actor, entityType: 'Report', entityId: updated._id, action: 'NOTE_ADDED', summary: `${updated.referenceCode}: internal note added` });
  broadcastReportUpdated(updated);
  return updated;
}

export function canSeeImages(report, user, task) {
  if (!user) return false;
  if (STAFF_ROLES.includes(user.role)) return true;
  if (report.createdBy && sameId(report.createdBy, user._id)) return true;
  return !!(task && sameId(task.assignedTo, user._id));
}
