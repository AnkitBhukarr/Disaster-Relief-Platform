import { Notification } from '../../models/index.js';
import { emit, rooms } from '../../realtime/index.js';
import { SOCKET_EVENTS } from '../../constants.js';

export function serializeNotification(n) {
  return {
    id: n._id.toString(),
    type: n.type,
    title: n.title,
    body: n.body,
    relatedEntityType: n.relatedEntityType,
    relatedEntityId: n.relatedEntityId ? String(n.relatedEntityId) : null,
    readAt: n.readAt ?? null,
    createdAt: n.createdAt,
  };
}

export async function notify(userIds, { type, title, body, relatedEntityType, relatedEntityId }) {
  const unique = [...new Set(userIds.filter(Boolean).map(String))];
  const docs = await Notification.insertMany(
    unique.map((userId) => ({ userId, type, title, body, relatedEntityType, relatedEntityId })),
  );
  for (const doc of docs) emit(rooms.user(doc.userId), SOCKET_EVENTS.NOTIFICATION_NEW, serializeNotification(doc));
  return docs;
}
