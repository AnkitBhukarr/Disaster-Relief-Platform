import { ASSIGNABLE_ROLES, SOCKET_EVENTS, STAFF_ONLY_TASK_STATUSES, STAFF_ROLES, TASK_TRANSITIONS } from '../../constants.js';
import { Report, Task } from '../../models/index.js';
import { emit, rooms } from '../../realtime/index.js';
import { conflict, forbidden, invalidTransition, notFound } from '../../utils/http.js';
import { sameId } from '../../utils/ids.js';
import { recordAudit } from '../audit/service.js';
import { notify } from '../notifications/service.js';
import { broadcastReportUpdated } from '../reports/events.js';

const isStaff = (u) => STAFF_ROLES.includes(u.role);

function broadcastTask(task, report, extra = {}) {
  const payload = {
    taskId: String(task._id),
    reportId: String(task.reportId),
    referenceCode: report?.referenceCode,
    status: task.status,
    assignedTo: task.assignedTo ? String(task.assignedTo._id ?? task.assignedTo) : null,
    updatedAt: task.updatedAt,
    ...extra,
  };
  const targets = [rooms.role('COORDINATOR'), rooms.role('ADMIN'), rooms.report(task.reportId)];
  if (task.assignedTo) targets.push(rooms.user(task.assignedTo._id ?? task.assignedTo));
  if (task.organizationId) targets.push(rooms.org(task.organizationId));
  // Open tasks disappear from other responders' "available" lists once claimed.
  if (extra.claimed) targets.push(rooms.role('RESPONDER'), rooms.role('NGO'));
  emit(targets, SOCKET_EVENTS.TASK_STATUS_CHANGED, payload);
}

export async function acceptTask(taskId, actor) {
  if (!ASSIGNABLE_ROLES.includes(actor.role) && !isStaff(actor)) throw forbidden();
  const existing = await Task.findById(taskId);
  if (!existing) throw notFound('Task not found');

  // Atomic claim: only succeeds if the task is still ASSIGNED and either open or assigned to this user.
  // Two responders racing for the same open task → exactly one wins, the other gets 409.
  const task = await Task.findOneAndUpdate(
    {
      _id: taskId,
      status: 'ASSIGNED',
      $or: [{ assignedTo: null }, { assignedTo: actor._id }],
    },
    {
      $set: {
        status: 'ACCEPTED',
        assignedTo: actor._id,
        acceptedAt: new Date(),
        ...(actor.organizationId ? { organizationId: actor.organizationId._id ?? actor.organizationId } : {}),
      },
      $push: { notes: { authorId: actor._id, authorRole: actor.role, status: 'ACCEPTED', text: 'Task accepted', createdAt: new Date() } },
    },
    { new: true },
  );
  if (!task) {
    if (existing.assignedTo && !sameId(existing.assignedTo, actor._id)) {
      throw conflict('This task has already been claimed by another responder');
    }
    throw invalidTransition(existing.status, 'ACCEPTED');
  }
  const wasOpen = !existing.assignedTo;
  const report = await Report.findByIdAndUpdate(
    task.reportId,
    { $set: { assignedTo: actor._id, assignedOrganizationId: task.organizationId ?? null } },
    { new: true },
  );
  await recordAudit({
    actor,
    entityType: 'Task',
    entityId: task._id,
    action: 'TASK_ACCEPTED',
    summary: `${report?.referenceCode ?? 'Task'} accepted by ${actor.name}`,
    before: { status: 'ASSIGNED', assignedTo: existing.assignedTo ? String(existing.assignedTo) : null },
    after: { status: 'ACCEPTED', assignedTo: String(actor._id) },
  });
  await notify([task.assignedBy], {
    type: 'TASK_STATUS',
    title: `${actor.name} accepted ${report?.referenceCode ?? 'a task'}`,
    relatedEntityType: 'Task',
    relatedEntityId: task._id,
  });
  broadcastTask(task, report, { claimed: wasOpen });
  if (report) broadcastReportUpdated(report, { taskStatus: task.status });
  return task;
}

export async function changeTaskStatus(taskId, { status, note }, actor) {
  const task = await Task.findById(taskId);
  if (!task) throw notFound('Task not found');
  const staff = isStaff(actor);
  if (!staff && !sameId(task.assignedTo, actor._id)) throw forbidden('Only the assigned responder or a coordinator can update this task');
  if (STAFF_ONLY_TASK_STATUSES.includes(status) && !staff) throw forbidden('Only coordinators can cancel tasks');
  if (!TASK_TRANSITIONS[task.status]?.includes(status)) throw invalidTransition(task.status, status);

  const now = new Date();
  const set = { status };
  if (status === 'RESOLVED') {
    set.completedAt = now;
    if (note) set.completionNote = note;
  }
  const updated = await Task.findOneAndUpdate(
    { _id: task._id, status: task.status },
    {
      $set: set,
      $push: { notes: { authorId: actor._id, authorRole: actor.role, status, text: note || undefined, createdAt: now } },
    },
    { new: true },
  );
  if (!updated) throw conflict('Task was updated by someone else. Refresh and try again.');

  // Keep the report in step with its task.
  let report;
  if (status === 'RESOLVED') {
    report = await Report.findByIdAndUpdate(task.reportId, { $set: { status: 'RESOLVED', resolvedAt: now } }, { new: true });
  } else if (status === 'CANCELLED') {
    report = await Report.findOneAndUpdate(
      { _id: task.reportId, activeTaskId: task._id },
      { $set: { status: 'VERIFIED' }, $unset: { activeTaskId: 1, assignedTo: 1, assignedOrganizationId: 1 } },
      { new: true },
    );
  } else {
    report = await Report.findById(task.reportId);
  }

  await recordAudit({
    actor,
    entityType: 'Task',
    entityId: updated._id,
    action: `TASK_${status}`,
    summary: `${report?.referenceCode ?? 'Task'}: ${task.status} → ${status}${note ? ` — ${note.slice(0, 120)}` : ''}`,
    before: { status: task.status },
    after: { status },
  });

  const recipients = [];
  if (!sameId(task.assignedBy, actor._id)) recipients.push(task.assignedBy);
  if (staff && task.assignedTo && !sameId(task.assignedTo, actor._id)) recipients.push(task.assignedTo);
  if (recipients.length) {
    await notify(recipients, {
      type: 'TASK_STATUS',
      title: `${report?.referenceCode ?? 'Task'} is now ${status.replace('_', ' ').toLowerCase()}`,
      body: note || undefined,
      relatedEntityType: 'Task',
      relatedEntityId: updated._id,
    });
  }
  // Reporter hears about final outcomes only; no promises about response times.
  if (report?.createdBy && status === 'RESOLVED') {
    await notify([report.createdBy], {
      type: 'REPORT_STATUS',
      title: `Your report ${report.referenceCode} was marked resolved`,
      relatedEntityType: 'Report',
      relatedEntityId: report._id,
    });
  }

  broadcastTask(updated, report);
  if (report) broadcastReportUpdated(report, { taskStatus: updated.status, publicChange: ['RESOLVED', 'CANCELLED'].includes(status) });
  return updated;
}

export async function addTaskNote(taskId, text, actor) {
  const task = await Task.findById(taskId);
  if (!task) throw notFound('Task not found');
  if (!isStaff(actor) && !sameId(task.assignedTo, actor._id)) throw forbidden();
  task.notes.push({ authorId: actor._id, authorRole: actor.role, status: task.status, text });
  await task.save();
  await recordAudit({ actor, entityType: 'Task', entityId: task._id, action: 'TASK_NOTE', summary: `Note: ${text.slice(0, 120)}` });
  broadcastTask(task, await Report.findById(task.reportId).select('referenceCode'));
  return task;
}
