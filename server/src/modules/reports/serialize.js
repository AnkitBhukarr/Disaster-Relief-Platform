import { PUBLIC_REPORT_STATUSES, STAFF_ROLES } from '../../constants.js';
import { approximatePoint } from '../../utils/geo.js';
import { sameId } from '../../utils/ids.js';
import { computePriority } from './priority.js';

const person = (u) => (u && u.name ? { id: String(u._id), name: u.name, role: u.role } : u ? { id: String(u._id ?? u) } : null);

function base(r) {
  return {
    id: r._id.toString(),
    referenceCode: r.referenceCode,
    category: r.category,
    title: r.title,
    urgency: r.urgency,
    status: r.status,
    isVerified: ['VERIFIED', 'ASSIGNED', 'RESOLVED'].includes(r.status) && !!r.verifiedAt,
    verifiedAt: r.verifiedAt ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function imageLinks(r) {
  return (r.images || []).map((_, i) => `/api/reports/${r._id}/images/${i}`);
}

/**
 * Field-level privacy filter.
 * ctx.task: the task linking `user` to this report, if any.
 * Returns null if the user must not see the report at all.
 */
export function serializeReport(r, user, ctx = {}) {
  const isStaff = user && STAFF_ROLES.includes(user.role);
  const isCreator = user && r.createdBy && sameId(r.createdBy, user._id);
  const task = ctx.task;
  const isAssignee = user && task && sameId(task.assignedTo, user._id);

  if (isStaff) {
    const contactAllowed = r.contactVisibility !== 'NONE';
    return {
      ...base(r),
      view: 'STAFF',
      description: r.description,
      peopleAffected: r.peopleAffected ?? null,
      location: r.location,
      locationLabel: r.locationLabel ?? null,
      images: imageLinks(r),
      contact: contactAllowed ? { name: r.contactName ?? null, phone: r.contactPhone ?? null } : null,
      contactVisibility: r.contactVisibility,
      createdBy: r.createdBy ? person(r.createdBy) : null,
      isAnonymous: !r.createdBy,
      assignedTo: person(r.assignedTo),
      activeTaskId: r.activeTaskId ? String(r.activeTaskId) : null,
      verifiedBy: person(r.verifiedBy),
      reviewedBy: person(r.reviewedBy),
      reviewedAt: r.reviewedAt ?? null,
      reviewReason: r.reviewReason ?? null,
      duplicateOf: r.duplicateOf ? String(r.duplicateOf._id ?? r.duplicateOf) : null,
      priorityCriteria: r.priorityCriteria ?? null,
      priorityScore: r.priorityScore ?? null,
      priorityBreakdown: r.priorityCriteria ? computePriority(r.urgency, r.priorityCriteria).breakdown : null,
      internalNotes: (r.internalNotes || []).map((n) => ({ author: person(n.authorId), text: n.text, createdAt: n.createdAt })),
      resolvedAt: r.resolvedAt ?? null,
    };
  }

  if (isAssignee) {
    const accepted = task.status !== 'ASSIGNED';
    const shareContact = accepted && r.contactVisibility === 'COORDINATORS_AND_ASSIGNED_RESPONDER';
    return {
      ...base(r),
      view: 'ASSIGNEE',
      description: r.description,
      peopleAffected: r.peopleAffected ?? null,
      location: r.location,
      locationLabel: r.locationLabel ?? null,
      images: imageLinks(r),
      contact: shareContact ? { name: r.contactName ?? null, phone: r.contactPhone ?? null } : null,
      priorityScore: r.priorityScore ?? null,
    };
  }

  if (isCreator) {
    return {
      ...base(r),
      view: 'OWNER',
      description: r.description,
      peopleAffected: r.peopleAffected ?? null,
      location: r.location,
      locationLabel: r.locationLabel ?? null,
      images: imageLinks(r),
      contact: { name: r.contactName ?? null, phone: r.contactPhone ?? null },
      contactVisibility: r.contactVisibility,
      reviewReason: ['NEEDS_INFO', 'REJECTED', 'DUPLICATE'].includes(r.status) ? r.reviewReason ?? null : null,
      // Responder identity is not disclosed to reporters.
      hasResponder: !!r.assignedTo,
      resolvedAt: r.resolvedAt ?? null,
    };
  }

  if (!PUBLIC_REPORT_STATUSES.includes(r.status)) return null;
  return {
    ...base(r),
    view: 'PUBLIC',
    location: approximatePoint(r.location),
  };
}

// Minimal, privacy-safe payload used for status-only realtime updates and reference lookups.
export function serializeStatusOnly(r, taskStatus) {
  return {
    id: r._id.toString(),
    referenceCode: r.referenceCode,
    category: r.category,
    title: r.title,
    status: r.status,
    isVerified: ['VERIFIED', 'ASSIGNED', 'RESOLVED'].includes(r.status) && !!r.verifiedAt,
    reviewReason: ['NEEDS_INFO', 'REJECTED', 'DUPLICATE'].includes(r.status) ? r.reviewReason ?? null : null,
    taskStatus: taskStatus ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
