import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { Notification } from '../../models/index.js';
import { notFound, ok } from '../../utils/http.js';
import { idParams } from '../../utils/ids.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { serializeNotification } from './service.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/',
  validate({ query: z.object({ unread: z.enum(['true', 'false']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = { userId: req.user._id };
    if (req.valid.query.unread === 'true') filter.readAt = null;
    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId: req.user._id, readAt: null }),
    ]);
    ok(res, { items: items.map(serializeNotification), unreadCount, ...pageMeta(p, total) });
  },
);

notificationsRouter.patch('/:id/read', validate({ params: idParams }), async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.valid.params.id, userId: req.user._id },
    { $set: { readAt: new Date() } },
    { new: true },
  );
  if (!n) throw notFound('Notification not found');
  ok(res, serializeNotification(n));
});

notificationsRouter.post('/read-all', async (req, res) => {
  const r = await Notification.updateMany({ userId: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  ok(res, { updated: r.modifiedCount });
});
