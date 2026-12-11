import { Router } from 'express';
import { z } from 'zod';
import { ACTIVE_TASK_STATUSES, ASSIGNABLE_ROLES, STAFF_ROLES, TASK_STATUS_LIST } from '../../constants.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { Task } from '../../models/index.js';
import { approximatePoint } from '../../utils/geo.js';
import { forbidden, notFound, ok } from '../../utils/http.js';
import { idParams, sameId } from '../../utils/ids.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { serializeReport } from '../reports/serialize.js';
import { acceptTask, addTaskNote, changeTaskStatus } from './service.js';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const person = (u) => (u?.name ? { id: String(u._id), name: u.name, role: u.role } : null);

function serializeTask(t, user) {
  const report = t.reportId?._id ? t.reportId : null;
  return {
    id: String(t._id),
    status: t.status,
    assignedTo: person(t.assignedTo),
    assignedBy: person(t.assignedBy),
    isOpen: !t.assignedTo,
    acceptedAt: t.acceptedAt ?? null,
    completedAt: t.completedAt ?? null,
    completionNote: t.completionNote ?? null,
    notes: (t.notes || []).map((n) => ({
      author: person(n.authorId) ?? { id: String(n.authorId) },
      authorRole: n.authorRole,
      status: n.status,
      text: n.text ?? null,
      createdAt: n.createdAt,
    })),
    report: report ? serializeReport(report, user, { task: t }) : null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

// Open tasks are shown with safe, limited information until someone accepts them.
function serializeOpenTask(t) {
  const r = t.reportId;
  return {
    id: String(t._id),
    status: t.status,
    isOpen: true,
    report: r && {
      id: String(r._id),
      referenceCode: r.referenceCode,
      category: r.category,
      title: r.title,
      urgency: r.urgency,
      priorityScore: r.priorityScore ?? null,
      location: approximatePoint(r.location),
      isVerified: !!r.verifiedAt,
    },
    createdAt: t.createdAt,
  };
}

const populateTask = (q) =>
  q
    .populate('reportId')
    .populate('assignedTo', 'name role')
    .populate('assignedBy', 'name role')
    .populate('notes.authorId', 'name role');

const statusList = z
  .string()
  .optional()
  .transform((s) => (s ? s.split(',').filter(Boolean) : undefined))
  .pipe(z.array(z.enum(TASK_STATUS_LIST)).optional());

tasksRouter.get(
  '/my',
  requireRole(...ASSIGNABLE_ROLES, ...STAFF_ROLES),
  validate({ query: z.object({ status: statusList, page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = { assignedTo: req.user._id };
    if (req.valid.query.status) filter.status = { $in: req.valid.query.status };
    const [items, total] = await Promise.all([
      populateTask(Task.find(filter).sort({ updatedAt: -1 }).skip(p.skip).limit(p.limit)),
      Task.countDocuments(filter),
    ]);
    ok(res, { items: items.map((t) => serializeTask(t, req.user)), ...pageMeta(p, total) });
  },
);

tasksRouter.get('/open', requireRole(...ASSIGNABLE_ROLES, ...STAFF_ROLES), async (_req, res) => {
  const items = await Task.find({ assignedTo: null, status: 'ASSIGNED' }).sort({ createdAt: -1 }).limit(50).populate('reportId');
  ok(res, { items: items.map(serializeOpenTask) });
});

// Coordinator task board.
tasksRouter.get(
  '/',
  requireRole(...STAFF_ROLES),
  validate({ query: z.object({ status: statusList, active: z.enum(['true', 'false']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = {};
    if (req.valid.query.status) filter.status = { $in: req.valid.query.status };
    else if (req.valid.query.active === 'true') filter.status = { $in: ACTIVE_TASK_STATUSES };
    const [items, total] = await Promise.all([
      populateTask(Task.find(filter).sort({ updatedAt: -1 }).skip(p.skip).limit(p.limit)),
      Task.countDocuments(filter),
    ]);
    ok(res, { items: items.map((t) => serializeTask(t, req.user)), ...pageMeta(p, total) });
  },
);

tasksRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  const task = await populateTask(Task.findById(req.valid.params.id));
  if (!task) throw notFound('Task not found');
  const staff = STAFF_ROLES.includes(req.user.role);
  if (!staff && !sameId(task.assignedTo, req.user._id)) {
    if (!task.assignedTo && ASSIGNABLE_ROLES.includes(req.user.role)) return ok(res, { task: serializeOpenTask(task) });
    throw forbidden();
  }
  ok(res, { task: serializeTask(task, req.user) });
});

tasksRouter.post('/:id/accept', validate({ params: idParams }), async (req, res) => {
  await acceptTask(req.valid.params.id, req.user);
  const task = await populateTask(Task.findById(req.valid.params.id));
  ok(res, { task: serializeTask(task, req.user) });
});

tasksRouter.patch(
  '/:id/status',
  validate({
    params: idParams,
    body: z
      .object({
        status: z.enum(['EN_ROUTE', 'ON_SCENE', 'RESOLVED', 'BLOCKED', 'CANCELLED', 'ACCEPTED']),
        note: z.string().trim().max(1000).optional(),
      })
      .strict()
      .refine((v) => v.status !== 'BLOCKED' || !!v.note, { message: 'Please say why the task is blocked', path: ['note'] }),
  }),
  async (req, res) => {
    await changeTaskStatus(req.valid.params.id, req.valid.body, req.user);
    const task = await populateTask(Task.findById(req.valid.params.id));
    ok(res, { task: serializeTask(task, req.user) });
  },
);

tasksRouter.post(
  '/:id/notes',
  validate({ params: idParams, body: z.object({ text: z.string().trim().min(1).max(1000) }).strict() }),
  async (req, res) => {
    await addTaskNote(req.valid.params.id, req.valid.body.text, req.user);
    const task = await populateTask(Task.findById(req.valid.params.id));
    ok(res, { task: serializeTask(task, req.user) });
  },
);
