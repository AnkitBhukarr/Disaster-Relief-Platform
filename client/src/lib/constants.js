// Mirrors server/src/constants.js — keep in sync.
export const CATEGORIES = [
  { value: 'RESCUE', label: 'Rescue', icon: '🛟' },
  { value: 'MEDICAL', label: 'Medical assistance', icon: '⚕️' },
  { value: 'FOOD', label: 'Food', icon: '🍲' },
  { value: 'WATER', label: 'Water', icon: '💧' },
  { value: 'SHELTER', label: 'Shelter', icon: '🏠' },
  { value: 'EVACUATION', label: 'Evacuation support', icon: '🚶' },
  { value: 'INFRASTRUCTURE', label: 'Damaged infrastructure', icon: '🚧' },
  { value: 'OTHER', label: 'Other', icon: '❔' },
];
export const categoryOf = (v) => CATEGORIES.find((c) => c.value === v) ?? { value: v, label: v, icon: '•' };

export const URGENCY = [
  { value: 'LOW', label: 'Low', hint: 'Can wait a day or more' },
  { value: 'MEDIUM', label: 'Medium', hint: 'Needed within a day' },
  { value: 'HIGH', label: 'High', hint: 'Needed within hours' },
  { value: 'CRITICAL', label: 'Critical', hint: 'Risk to life right now' },
];

export const REPORT_STATUS = {
  PENDING_REVIEW: { label: 'Unverified · awaiting review', short: 'Unverified', icon: '⏳', tone: 'warn' },
  VERIFIED: { label: 'Verified', short: 'Verified', icon: '✔', tone: 'ok' },
  NEEDS_INFO: { label: 'Needs more information', short: 'Needs info', icon: '❓', tone: 'warn' },
  ASSIGNED: { label: 'Verified · assigned', short: 'Assigned', icon: '👥', tone: 'info' },
  RESOLVED: { label: 'Resolved', short: 'Resolved', icon: '✅', tone: 'done' },
  REJECTED: { label: 'Rejected', short: 'Rejected', icon: '✖', tone: 'muted' },
  DUPLICATE: { label: 'Duplicate', short: 'Duplicate', icon: '⧉', tone: 'muted' },
};

export const TASK_STATUS = {
  ASSIGNED: { label: 'Assigned · not accepted', short: 'Assigned', icon: '📋', tone: 'warn' },
  ACCEPTED: { label: 'Accepted', short: 'Accepted', icon: '👍', tone: 'info' },
  EN_ROUTE: { label: 'En route', short: 'En route', icon: '➜', tone: 'info' },
  ON_SCENE: { label: 'On scene', short: 'On scene', icon: '📍', tone: 'info' },
  RESOLVED: { label: 'Resolved', short: 'Resolved', icon: '✅', tone: 'done' },
  BLOCKED: { label: 'Blocked', short: 'Blocked', icon: '⛔', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', short: 'Cancelled', icon: '✖', tone: 'muted' },
};

// Next steps a responder can take from each task status (server enforces the same rules).
export const RESPONDER_NEXT = {
  ACCEPTED: ['EN_ROUTE', 'BLOCKED'],
  EN_ROUTE: ['ON_SCENE', 'BLOCKED'],
  ON_SCENE: ['RESOLVED', 'BLOCKED'],
  BLOCKED: ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'],
};

export const CONTACT_VISIBILITY = [
  { value: 'COORDINATORS_ONLY', label: 'Only verified coordinators' },
  { value: 'COORDINATORS_AND_ASSIGNED_RESPONDER', label: 'Coordinators and the responder assigned to help' },
  { value: 'NONE', label: 'Nobody — I do not want to be contacted' },
];

export const ROLE_LABEL = {
  REPORTER: 'Reporter',
  RESPONDER: 'Volunteer / responder',
  NGO: 'NGO / relief org',
  COORDINATOR: 'Coordinator',
  ADMIN: 'Administrator',
};

export const DISCLAIMER =
  'This platform is for community coordination and does not replace official emergency services. If someone is in immediate danger, contact the appropriate local emergency number or authorities. Do not enter dangerous areas or attempt a rescue unless trained and authorized.';

// Default map centre (the example region from the project brief). Override with VITE_MAP_CENTER="lat,lng".
const envCenter = import.meta.env.VITE_MAP_CENTER?.split(',').map(Number);
export const MAP_CENTER = envCenter?.length === 2 && envCenter.every(Number.isFinite) ? envCenter : [27.672, 75.122];
