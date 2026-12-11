import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ASSIGNABLE_ROLES, ROLE_LIST, STAFF_ROLES } from '../../constants.js';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { Organization, Task, User } from '../../models/index.js';
import { badRequest, notFound, ok } from '../../utils/http.js';
import { idParams, objectId } from '../../utils/ids.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { recordAudit } from '../audit/service.js';
import { ACTIVE_TASK_STATUSES } from '../../constants.js';

export const usersRouter = Router();

// Coordinators need the list of people they can assign tasks to (with current workload).
usersRouter.get('/assignable', requireRole(...STAFF_ROLES), async (_req, res) => {
  const users = await User.find({ role: { $in: ASSIGNABLE_ROLES }, isActive: true })
    .populate('organizationId', 'name isVerified')
    .sort({ name: 1 });
  const load = await Task.aggregate([
    { $match: { assignedTo: { $in: users.map((u) => u._id) }, status: { $in: ACTIVE_TASK_STATUSES } } },
    { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
  ]);
  const loadMap = new Map(load.map((l) => [String(l._id), l.count]));
  ok(res, {
    items: users.map((u) => ({
      id: u._id.toString(),
      name: u.name,
      role: u.role,
      organization: u.organizationId?.name ? { id: String(u.organizationId._id), name: u.organizationId.name } : null,
      activeTasks: loadMap.get(String(u._id)) ?? 0,
    })),
  });
});

usersRouter.get('/organizations', requireRole(...ROLE_LIST), async (_req, res) => {
  const orgs = await Organization.find().sort({ name: 1 });
  ok(res, { items: orgs.map((o) => ({ id: o._id.toString(), name: o.name, type: o.type, isVerified: o.isVerified })) });
});

// ---- Admin-only user management ----

usersRouter.get(
  '/',
  requireRole('ADMIN'),
  validate({ query: z.object({ role: z.enum(ROLE_LIST).optional(), q: z.string().max(100).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = {};
    if (req.valid.query.role) filter.role = req.valid.query.role;
    if (req.valid.query.q) {
      const rx = new RegExp(req.valid.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: rx }, { email: rx }];
    }
    const [items, total] = await Promise.all([
      User.find(filter).populate('organizationId', 'name').sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
      User.countDocuments(filter),
    ]);
    ok(res, { items: items.map((u) => u.toSafeJSON()), ...pageMeta(p, total) });
  },
);

const createUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(200),
  role: z.enum(ROLE_LIST),
  phone: z.string().trim().max(30).optional(),
  organizationId: objectId.optional(),
});

usersRouter.post('/', requireRole('ADMIN'), validate({ body: createUserSchema }), async (req, res) => {
  const { password, ...rest } = req.valid.body;
  if (rest.organizationId && !(await Organization.exists({ _id: rest.organizationId }))) throw badRequest('Unknown organization');
  const user = await User.create({ ...rest, passwordHash: await bcrypt.hash(password, 10) });
  await recordAudit({ actor: req.user, entityType: 'User', entityId: user._id, action: 'USER_CREATED', summary: `Created ${user.role} account ${user.email}`, after: { role: user.role } });
  ok(res, { user: user.toSafeJSON() }, 201);
});

const updateUserSchema = z
  .object({
    role: z.enum(ROLE_LIST).optional(),
    isActive: z.boolean().optional(),
    organizationId: objectId.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

usersRouter.patch('/:id', requireRole('ADMIN'), validate({ params: idParams, body: updateUserSchema }), async (req, res) => {
  const { id } = req.valid.params;
  const body = req.valid.body;
  if (String(req.user._id) === id && (body.role && body.role !== 'ADMIN' || body.isActive === false)) {
    throw badRequest('Admins cannot demote or deactivate themselves');
  }
  const user = await User.findById(id);
  if (!user) throw notFound('User not found');
  const before = { role: user.role, isActive: user.isActive, organizationId: user.organizationId ? String(user.organizationId) : null };
  if (body.role) user.role = body.role;
  if (body.isActive !== undefined) user.isActive = body.isActive;
  if (body.organizationId !== undefined) user.organizationId = body.organizationId;
  await user.save();
  const after = { role: user.role, isActive: user.isActive, organizationId: user.organizationId ? String(user.organizationId) : null };
  await recordAudit({ actor: req.user, entityType: 'User', entityId: user._id, action: 'USER_UPDATED', summary: `Updated ${user.email}`, before, after });
  ok(res, { user: user.toSafeJSON() });
});
