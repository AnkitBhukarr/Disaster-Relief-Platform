// Shared enums and state-transition rules. Mirrored in client/src/lib/constants.js.

export const ROLES = Object.freeze({
  REPORTER: 'REPORTER',
  RESPONDER: 'RESPONDER',
  NGO: 'NGO',
  COORDINATOR: 'COORDINATOR',
  ADMIN: 'ADMIN',
});
export const ROLE_LIST = Object.values(ROLES);
export const STAFF_ROLES = [ROLES.COORDINATOR, ROLES.ADMIN];
export const ASSIGNABLE_ROLES = [ROLES.RESPONDER, ROLES.NGO];

export const CATEGORIES = [
  'RESCUE',
  'MEDICAL',
  'FOOD',
  'WATER',
  'SHELTER',
  'EVACUATION',
  'INFRASTRUCTURE',
  'OTHER',
];

export const URGENCY = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export const REPORT_STATUS = Object.freeze({
  PENDING_REVIEW: 'PENDING_REVIEW',
  VERIFIED: 'VERIFIED',
  NEEDS_INFO: 'NEEDS_INFO',
  ASSIGNED: 'ASSIGNED',
  RESOLVED: 'RESOLVED',
  REJECTED: 'REJECTED',
  DUPLICATE: 'DUPLICATE',
});
export const REPORT_STATUS_LIST = Object.values(REPORT_STATUS);

// Statuses a coordinator can set through the review endpoint, keyed by current status.
export const REVIEW_TRANSITIONS = {
  PENDING_REVIEW: ['VERIFIED', 'NEEDS_INFO', 'REJECTED', 'DUPLICATE'],
  NEEDS_INFO: ['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'DUPLICATE'],
  // Corrections: rejected/duplicate reports are reopened, never deleted.
  REJECTED: ['PENDING_REVIEW'],
  DUPLICATE: ['PENDING_REVIEW'],
  VERIFIED: ['NEEDS_INFO', 'DUPLICATE', 'REJECTED'],
  ASSIGNED: [],
  RESOLVED: [],
};

// Reports visible to everyone (public map) — only human-verified ones.
export const PUBLIC_REPORT_STATUSES = ['VERIFIED', 'ASSIGNED', 'RESOLVED'];

export const TASK_STATUS = Object.freeze({
  ASSIGNED: 'ASSIGNED',
  ACCEPTED: 'ACCEPTED',
  EN_ROUTE: 'EN_ROUTE',
  ON_SCENE: 'ON_SCENE',
  RESOLVED: 'RESOLVED',
  BLOCKED: 'BLOCKED',
  CANCELLED: 'CANCELLED',
});
export const TASK_STATUS_LIST = Object.values(TASK_STATUS);
export const ACTIVE_TASK_STATUSES = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'BLOCKED'];

// Transitions via PATCH /tasks/:id/status (ASSIGNED → ACCEPTED goes through /accept).
export const TASK_TRANSITIONS = {
  ASSIGNED: ['CANCELLED'],
  ACCEPTED: ['EN_ROUTE', 'BLOCKED', 'CANCELLED'],
  EN_ROUTE: ['ON_SCENE', 'BLOCKED', 'CANCELLED'],
  ON_SCENE: ['RESOLVED', 'BLOCKED', 'CANCELLED'],
  BLOCKED: ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'CANCELLED'],
  RESOLVED: [],
  CANCELLED: [],
};
// Only coordinators/admins may cancel.
export const STAFF_ONLY_TASK_STATUSES = ['CANCELLED'];

export const CONTACT_VISIBILITY = ['NONE', 'COORDINATORS_ONLY', 'COORDINATORS_AND_ASSIGNED_RESPONDER'];

export const RESOURCE_STATUS = ['AVAILABLE', 'LOW', 'DEPLETED', 'UNAVAILABLE'];
export const REQUEST_STATUS = ['OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'];
export const ALLOCATION_STATUS = ['RESERVED', 'DISPATCHED', 'RECEIVED', 'CANCELLED'];
export const ALLOCATION_TRANSITIONS = {
  RESERVED: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
};

export const PAGE_LIMIT_MAX = 50;

export const SOCKET_EVENTS = Object.freeze({
  REPORT_CREATED: 'report:created',
  REPORT_UPDATED: 'report:updated',
  TASK_ASSIGNED: 'task:assigned',
  TASK_STATUS_CHANGED: 'task:statusChanged',
  RESOURCE_UPDATED: 'resource:updated',
  NOTIFICATION_NEW: 'notification:new',
  ACTIVITY_NEW: 'activity:new',
});
