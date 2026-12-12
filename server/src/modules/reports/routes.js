import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { z } from 'zod';
import { CATEGORIES, CONTACT_VISIBILITY, REPORT_STATUS_LIST, STAFF_ROLES, URGENCY } from '../../constants.js';
import { requireRole } from '../../middleware/auth.js';
import { lookupLimiter, reportCreateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { AuditEvent, Report, Task } from '../../models/index.js';
import { badRequest, forbidden, notFound, ok } from '../../utils/http.js';
import { idParams, objectId } from '../../utils/ids.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { serializeAudit } from '../audit/service.js';
import { findImage, imageUpload, openImageStream, saveImage } from '../uploads/storage.js';
import { serializeReport, serializeStatusOnly } from './serialize.js';
import {
  REPORT_POPULATE,
  addInternalNote,
  assignReport,
  buildListFilter,
  canSeeImages,
  createReport,
  loadReportForUser,
  reviewReport,
  sortFor,
} from './service.js';

export const reportsRouter = Router();

// ---------- Schemas ----------

const pointInput = z
  .object({
    type: z.literal('Point'),
    coordinates: z.tuple([
      z.number().finite().min(-180).max(180), // longitude
      z.number().finite().min(-90).max(90), // latitude
    ]),
  })
  .strict();

const text = (max) => z.string().trim().max(max);

export const createReportSchema = z
  .object({
    category: z.enum(CATEGORIES),
    title: text(120).min(3, 'Title must be at least 3 characters'),
    description: text(2000).min(10, 'Please describe the situation in at least 10 characters'),
    urgency: z.enum(URGENCY),
    peopleAffected: z.number().int().min(0).max(100000).optional(),
    location: pointInput,
    locationLabel: text(200).optional(),
    contactName: text(100).optional(),
    contactPhone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d][\d\s()-]{4,}$/, 'Phone number looks invalid')
      .optional()
      .or(z.literal('')),
    contactVisibility: z.enum(CONTACT_VISIBILITY).default('COORDINATORS_ONLY'),
  })
  .strict();

const csv = (values) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map((v) => v.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(values)).max(values.length).optional());

const listQuery = z.object({
  scope: z.enum(['all', 'mine']).optional(),
  status: csv(REPORT_STATUS_LIST),
  category: csv(CATEGORIES),
  urgency: csv(URGENCY),
  q: z.string().trim().max(100).optional(),
  bbox: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map(Number) : undefined))
    .pipe(
      z
        .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number().min(-180).max(180), z.number().min(-90).max(90)])
        .optional(),
    ),
  sort: z.enum(['newest', 'oldest', 'priority', 'urgency']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).optional(),
});

const priorityCriteria = z
  .object({
    threatToLife: z.boolean().default(false),
    peopleAtRisk: z.number().int().min(0).max(100000).default(0),
    timeSensitive: z.boolean().default(false),
    vulnerablePeople: z.boolean().default(false),
    resourceNeed: z.boolean().default(false),
  })
  .strict();

const reviewSchema = z
  .object({
    status: z.enum(['VERIFIED', 'NEEDS_INFO', 'REJECTED', 'DUPLICATE', 'PENDING_REVIEW']).optional(),
    reason: text(500).optional(),
    note: text(1000).optional(),
    duplicateOf: objectId.optional(),
    priorityCriteria: priorityCriteria.optional(),
  })
  .strict();

const assignSchema = z
  .object({
    responderId: objectId.optional(),
    openToAll: z.boolean().optional(),
    note: text(1000).optional(),
  })
  .strict()
  .refine((v) => !!v.responderId !== !!v.openToAll, 'Provide either responderId or openToAll: true');

// ---------- Routes ----------

// Public reporting: no account needed (brief §9). Accepts JSON, or multipart with a `payload` JSON
// field plus an optional `image` file.
reportsRouter.post('/', reportCreateLimiter, imageUpload.single('image'), async (req, res) => {
  let raw = req.body;
  if (req.is('multipart/form-data')) {
    try {
      raw = JSON.parse(req.body?.payload ?? '{}');
    } catch {
      throw badRequest('payload must be valid JSON');
    }
  }
  const parsed = createReportSchema.safeParse(raw);
  if (!parsed.success) {
    throw badRequest(
      'Validation failed',
      parsed.error.issues.map((i) => ({ path: ['body', ...i.path].join('.'), message: i.message })),
    );
  }
  const data = { ...parsed.data };
  if (!data.contactPhone) delete data.contactPhone;
  const images = req.file ? [await saveImage(req.file)] : [];
  const report = await createReport(data, req.user, images);
  ok(
    res,
    {
      report: serializeReport(report, req.user) ?? serializeStatusOnly(report),
      referenceCode: report.referenceCode,
      submittedAt: report.createdAt,
      status: report.status,
    },
    201,
  );
});

reportsRouter.get('/', validate({ query: listQuery }), async (req, res) => {
  const q = req.valid.query;
  const p = pageParams(q);
  const filter = buildListFilter(q, req.user);
  const [docs, total] = await Promise.all([
    Report.find(filter).sort(sortFor(q.sort)).skip(p.skip).limit(p.limit).populate(REPORT_POPULATE),
    Report.countDocuments(filter),
  ]);
  const tasks = req.user
    ? await Task.find({ reportId: { $in: docs.map((d) => d._id) }, assignedTo: req.user._id })
    : [];
  const taskByReport = new Map(tasks.map((t) => [String(t.reportId), t]));
  const items = docs.map((d) => serializeReport(d, req.user, { task: taskByReport.get(String(d._id)) })).filter(Boolean);
  ok(res, { items, ...pageMeta(p, total) });
});

// Anyone with a reference code can check status, without personal details.
reportsRouter.get(
  '/lookup/:code',
  lookupLimiter,
  validate({ params: z.object({ code: z.string().trim().toUpperCase().regex(/^DR-[A-Z0-9]{4}-[A-Z0-9]{4}$/, 'Invalid reference code') }) }),
  async (req, res) => {
    const report = await Report.findOne({ referenceCode: req.valid.params.code });
    if (!report) throw notFound('No report with that reference code');
    const task = report.activeTaskId ? await Task.findById(report.activeTaskId).select('status') : null;
    ok(res, { report: serializeStatusOnly(report, task?.status) });
  },
);

reportsRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  const { report, task } = await loadReportForUser(req.valid.params.id, req.user);
  const view = serializeReport(report, req.user, { task });
  if (!view) throw notFound('Report not found');
  let activeTask = null;
  if (req.user && STAFF_ROLES.includes(req.user.role) && report.activeTaskId) {
    const t = await Task.findById(report.activeTaskId).populate('assignedTo', 'name role');
    if (t) activeTask = { id: String(t._id), status: t.status, assignedTo: t.assignedTo ? { id: String(t.assignedTo._id), name: t.assignedTo.name } : null, updatedAt: t.updatedAt };
  }
  ok(res, { report: view, activeTask, myTask: task ? { id: String(task._id), status: task.status } : null });
});

reportsRouter.get('/:id/history', requireRole(...STAFF_ROLES), validate({ params: idParams }), async (req, res) => {
  const reportId = req.valid.params.id;
  const taskIds = (await Task.find({ reportId }).select('_id')).map((t) => t._id);
  const events = await AuditEvent.find({
    $or: [{ entityType: 'Report', entityId: reportId }, { entityType: 'Task', entityId: { $in: taskIds } }],
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('actorId', 'name role');
  ok(res, { items: events.map((e) => serializeAudit(e)) });
});

reportsRouter.patch(
  '/:id/review',
  requireRole(...STAFF_ROLES),
  validate({ params: idParams, body: reviewSchema }),
  async (req, res) => {
    const updated = await reviewReport(req.valid.params.id, req.valid.body, req.user);
    await updated.populate(REPORT_POPULATE);
    ok(res, { report: serializeReport(updated, req.user) });
  },
);

reportsRouter.patch(
  '/:id/assign',
  requireRole(...STAFF_ROLES),
  validate({ params: idParams, body: assignSchema }),
  async (req, res) => {
    const { report, task } = await assignReport(req.valid.params.id, req.valid.body, req.user);
    await report.populate(REPORT_POPULATE);
    ok(res, { report: serializeReport(report, req.user), task: { id: String(task._id), status: task.status } });
  },
);

reportsRouter.post(
  '/:id/notes',
  requireRole(...STAFF_ROLES),
  validate({ params: idParams, body: z.object({ text: text(1000).min(1) }).strict() }),
  async (req, res) => {
    const updated = await addInternalNote(req.valid.params.id, req.valid.body.text, req.user);
    await updated.populate(REPORT_POPULATE);
    ok(res, { report: serializeReport(updated, req.user) });
  },
);

reportsRouter.get(
  '/:id/images/:index',
  validate({ params: z.object({ id: objectId, index: z.coerce.number().int().min(0).max(10) }) }),
  async (req, res) => {
    const { id, index } = req.valid.params;
    const report = await Report.findById(id).select('images createdBy');
    if (!report || !report.images?.[index]) throw notFound('Image not found');
    const task = req.user ? await Task.findOne({ reportId: id, assignedTo: req.user._id }) : null;
    if (!canSeeImages(report, req.user, task)) throw forbidden('You are not allowed to view this image');
    const image = await findImage(report.images[index]);
    if (!image) throw notFound('Image not found');
    res.setHeader('Content-Type', image.mime);
    res.setHeader('Content-Length', image.length);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // pipeline() destroys the response if the read fails midway; nothing more can be sent then.
    // A client closing the connection early is normal and not logged.
    await pipeline(openImageStream(image.id), res).catch((err) => {
      if (err?.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Image stream failed', err);
    });
  },
);
