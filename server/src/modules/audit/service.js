import { AuditEvent } from '../../models/index.js';
import { emit, rooms } from '../../realtime/index.js';
import { SOCKET_EVENTS } from '../../constants.js';

export async function recordAudit({ actor, entityType, entityId, action, summary, before, after }) {
  const event = await AuditEvent.create({
    actorId: actor?._id ?? null,
    actorRole: actor?.role ?? 'PUBLIC',
    actorOrganizationId: actor?.organizationId?._id ?? actor?.organizationId ?? undefined,
    entityType,
    entityId,
    action,
    summary,
    before,
    after,
  });
  emit([rooms.role('COORDINATOR'), rooms.role('ADMIN')], SOCKET_EVENTS.ACTIVITY_NEW, serializeAudit(event, actor));
  return event;
}

export function serializeAudit(e, actor) {
  const a = actor ?? (e.actorId?.name ? e.actorId : null);
  return {
    id: e._id.toString(),
    actor: a ? { id: String(a._id), name: a.name, role: e.actorRole } : { id: null, name: e.actorId ? 'User' : 'Public reporter', role: e.actorRole },
    entityType: e.entityType,
    entityId: String(e.entityId),
    action: e.action,
    summary: e.summary,
    before: e.before,
    after: e.after,
    createdAt: e.createdAt,
  };
}
