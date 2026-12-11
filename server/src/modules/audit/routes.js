import { Router } from 'express';
import { z } from 'zod';
import { STAFF_ROLES } from '../../constants.js';
import { requireAuth, orgIdOf } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { AuditEvent } from '../../models/index.js';
import { ok } from '../../utils/http.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { serializeAudit } from './service.js';

export const auditRouter = Router();
auditRouter.use(requireAuth);

// Scope follows the permission matrix: staff see everything, NGOs see their org, others see their own.
auditRouter.get(
  '/',
  validate({ query: z.object({ entityType: z.enum(['Report', 'Task', 'Resource', 'ResourceRequest', 'Allocation', 'User', 'System']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = {};
    if (req.valid.query.entityType) filter.entityType = req.valid.query.entityType;
    if (!STAFF_ROLES.includes(req.user.role)) {
      const org = orgIdOf(req.user);
      if (req.user.role === 'NGO' && org) filter.actorOrganizationId = org;
      else filter.actorId = req.user._id;
    }
    const [items, total] = await Promise.all([
      AuditEvent.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('actorId', 'name role'),
      AuditEvent.countDocuments(filter),
    ]);
    ok(res, { items: items.map((e) => serializeAudit(e)), ...pageMeta(p, total) });
  },
);
