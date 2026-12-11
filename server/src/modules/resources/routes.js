import { Router } from 'express';
import { z } from 'zod';
import { RESOURCE_STATUS, STAFF_ROLES, URGENCY } from '../../constants.js';
import { orgIdOf, requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { Allocation, Organization, Report, Resource, ResourceRequest } from '../../models/index.js';
import { approximatePoint } from '../../utils/geo.js';
import { badRequest, conflict, forbidden, notFound, ok } from '../../utils/http.js';
import { idParams, objectId, sameId } from '../../utils/ids.js';
import { pageMeta, pageParams } from '../../utils/pagination.js';
import { recordAudit } from '../audit/service.js';
import { assertCanManageResource, broadcastResource, changeAllocationStatus, createAllocation, resourceStatusFor } from './service.js';

const point = z
  .object({
    type: z.literal('Point'),
    coordinates: z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)]),
  })
  .strict();
const text = (max) => z.string().trim().max(max);
const isStaff = (u) => u && STAFF_ROLES.includes(u.role);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ======================= Resources =======================
export const resourcesRouter = Router();

function serializeResource(r, user) {
  const privileged = user && (isStaff(user) || user.role === 'NGO' || user.role === 'RESPONDER');
  return {
    id: String(r._id),
    itemName: r.itemName,
    category: r.category,
    quantityAvailable: r.quantityAvailable,
    unit: r.unit,
    status: r.status,
    organization: r.organizationId?.name
      ? { id: String(r.organizationId._id), name: r.organizationId.name, isVerified: !!r.organizationId.isVerified }
      : { id: String(r.organizationId) },
    location: privileged ? r.location : approximatePoint(r.location),
    locationLabel: privileged ? r.locationLabel ?? null : null,
    availabilityStart: r.availabilityStart ?? null,
    availabilityEnd: r.availabilityEnd ?? null,
    // Stock is reported by the organization; the UI shows "as of" this time rather than claiming presence.
    stockConfirmedAt: r.stockConfirmedAt,
    canManage: !!user && (isStaff(user) || (user.role === 'NGO' && sameId(orgIdOf(user), r.organizationId))),
    updatedAt: r.updatedAt,
  };
}

resourcesRouter.get(
  '/',
  validate({
    query: z.object({
      q: z.string().trim().max(80).optional(),
      mine: z.enum(['true', 'false']).optional(),
      status: z.enum(RESOURCE_STATUS).optional(),
      bbox: z
        .string()
        .optional()
        .transform((s) => (s ? s.split(',').map(Number) : undefined))
        .pipe(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number().min(-180).max(180), z.number().min(-90).max(90)]).optional()),
      page: z.coerce.number().optional(),
      limit: z.coerce.number().optional(),
    }),
  }),
  async (req, res) => {
    const q = req.valid.query;
    const p = pageParams(q);
    const filter = {};
    if (q.q) filter.itemName = new RegExp(escapeRegex(q.q), 'i');
    if (q.status) filter.status = q.status;
    if (q.mine === 'true' && req.user?.role === 'NGO') filter.organizationId = orgIdOf(req.user);
    if (q.bbox) filter.location = { $geoWithin: { $box: [[q.bbox[0], q.bbox[1]], [q.bbox[2], q.bbox[3]]] } };
    if (!req.user) filter.status = { $in: ['AVAILABLE', 'LOW'] };
    const [items, total] = await Promise.all([
      Resource.find(filter).sort({ itemName: 1, updatedAt: -1 }).skip(p.skip).limit(p.limit).populate('organizationId', 'name isVerified'),
      Resource.countDocuments(filter),
    ]);
    ok(res, { items: items.map((r) => serializeResource(r, req.user)), ...pageMeta(p, total) });
  },
);

const resourceCreate = z
  .object({
    itemName: text(80).min(2),
    category: text(40).optional(),
    quantityAvailable: z.number().int().min(0).max(10_000_000),
    unit: text(20).min(1),
    location: point,
    locationLabel: text(200).optional(),
    availabilityStart: z.coerce.date().optional(),
    availabilityEnd: z.coerce.date().optional(),
    organizationId: objectId.optional(), // coordinators must choose; NGOs use their own org
  })
  .strict();

resourcesRouter.post('/', requireRole('NGO', ...STAFF_ROLES), validate({ body: resourceCreate }), async (req, res) => {
  const body = { ...req.valid.body };
  if (req.user.role === 'NGO') {
    if (!orgIdOf(req.user)) throw badRequest('Your account is not linked to an organization');
    body.organizationId = orgIdOf(req.user);
  } else if (!body.organizationId) {
    throw badRequest('organizationId is required');
  }
  if (!(await Organization.exists({ _id: body.organizationId }))) throw badRequest('Unknown organization');
  if (body.availabilityStart && body.availabilityEnd && body.availabilityEnd < body.availabilityStart) throw badRequest('Availability window ends before it starts');
  const resource = await Resource.create({
    ...body,
    createdBy: req.user._id,
    status: resourceStatusFor(body.quantityAvailable),
    stockConfirmedAt: new Date(),
    stockConfirmedBy: req.user._id,
  });
  await recordAudit({ actor: req.user, entityType: 'Resource', entityId: resource._id, action: 'RESOURCE_CREATED', summary: `Listed ${resource.quantityAvailable} ${resource.unit} of ${resource.itemName}` });
  broadcastResource(resource);
  await resource.populate('organizationId', 'name isVerified');
  ok(res, { resource: serializeResource(resource, req.user) }, 201);
});

const resourceUpdate = z
  .object({
    quantityAvailable: z.number().int().min(0).max(10_000_000).optional(),
    status: z.enum(['AVAILABLE', 'LOW', 'UNAVAILABLE']).optional(),
    locationLabel: text(200).optional(),
    availabilityStart: z.coerce.date().nullable().optional(),
    availabilityEnd: z.coerce.date().nullable().optional(),
    // Optimistic concurrency: client sends the quantity it saw, so concurrent edits don't silently overwrite.
    expectedQuantity: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).some((k) => k !== 'expectedQuantity'), 'Nothing to update');

resourcesRouter.patch('/:id', requireRole('NGO', ...STAFF_ROLES), validate({ params: idParams, body: resourceUpdate }), async (req, res) => {
  const resource = await Resource.findById(req.valid.params.id);
  if (!resource) throw notFound('Resource not found');
  assertCanManageResource(req.user, resource);
  const { expectedQuantity, ...changes } = req.valid.body;
  const before = { quantityAvailable: resource.quantityAvailable, status: resource.status };
  const filter = { _id: resource._id };
  if (expectedQuantity !== undefined) filter.quantityAvailable = expectedQuantity;
  const qty = changes.quantityAvailable ?? resource.quantityAvailable;
  const set = { ...changes, status: resourceStatusFor(qty, changes.status ?? resource.status), stockConfirmedAt: new Date(), stockConfirmedBy: req.user._id };
  const updated = await Resource.findOneAndUpdate(filter, { $set: set }, { new: true, runValidators: true }).populate('organizationId', 'name isVerified');
  if (!updated) throw conflict('Stock changed since you loaded it. Refresh and try again.');
  await recordAudit({
    actor: req.user,
    entityType: 'Resource',
    entityId: updated._id,
    action: 'RESOURCE_UPDATED',
    summary: `${updated.itemName}: ${before.quantityAvailable} → ${updated.quantityAvailable} ${updated.unit}`,
    before,
    after: { quantityAvailable: updated.quantityAvailable, status: updated.status },
  });
  broadcastResource(updated);
  ok(res, { resource: serializeResource(updated, req.user) });
});

// ======================= Resource requests =======================
export const resourceRequestsRouter = Router();
resourceRequestsRouter.use(requireAuth);

function serializeRequest(r) {
  return {
    id: String(r._id),
    itemName: r.itemName,
    quantityNeeded: r.quantityNeeded,
    quantityAllocated: r.quantityAllocated,
    quantityReceived: r.quantityReceived,
    remaining: Math.max(r.quantityNeeded - r.quantityAllocated, 0),
    unit: r.unit,
    urgency: r.urgency,
    status: r.status,
    destination: r.destination,
    destinationLabel: r.destinationLabel ?? null,
    reportId: r.reportId ? String(r.reportId) : null,
    requestedBy: r.requestedBy?.name ? { id: String(r.requestedBy._id), name: r.requestedBy.name, role: r.requestedBy.role } : { id: String(r.requestedBy) },
    organization: r.organizationId?.name ? { id: String(r.organizationId._id), name: r.organizationId.name } : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

resourceRequestsRouter.get(
  '/',
  requireRole('NGO', 'RESPONDER', ...STAFF_ROLES),
  validate({ query: z.object({ status: z.enum(['OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED', 'ACTIVE']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }),
  async (req, res) => {
    const p = pageParams(req.valid.query);
    const filter = {};
    const s = req.valid.query.status;
    if (s === 'ACTIVE') filter.status = { $in: ['OPEN', 'PARTIALLY_FULFILLED'] };
    else if (s) filter.status = s;
    const [items, total] = await Promise.all([
      ResourceRequest.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('requestedBy', 'name role').populate('organizationId', 'name'),
      ResourceRequest.countDocuments(filter),
    ]);
    ok(res, { items: items.map(serializeRequest), ...pageMeta(p, total) });
  },
);

const requestCreate = z
  .object({
    itemName: text(80).min(2),
    quantityNeeded: z.number().int().min(1).max(10_000_000),
    unit: text(20).min(1),
    destination: point,
    destinationLabel: text(200).optional(),
    urgency: z.enum(URGENCY).default('MEDIUM'),
    reportId: objectId.optional(),
  })
  .strict();

resourceRequestsRouter.post('/', requireRole('NGO', ...STAFF_ROLES), validate({ body: requestCreate }), async (req, res) => {
  if (req.valid.body.reportId && !(await Report.exists({ _id: req.valid.body.reportId }))) throw badRequest('Linked report not found');
  const request = await ResourceRequest.create({ ...req.valid.body, requestedBy: req.user._id, organizationId: orgIdOf(req.user) ?? undefined });
  await recordAudit({ actor: req.user, entityType: 'ResourceRequest', entityId: request._id, action: 'REQUEST_CREATED', summary: `Requested ${request.quantityNeeded} ${request.unit} of ${request.itemName}` });
  broadcastResource(null, { requestId: String(request._id) });
  await request.populate('requestedBy', 'name role');
  ok(res, { request: serializeRequest(request) }, 201);
});

resourceRequestsRouter.patch(
  '/:id/cancel',
  requireRole('NGO', ...STAFF_ROLES),
  validate({ params: idParams }),
  async (req, res) => {
    const r = await ResourceRequest.findById(req.valid.params.id);
    if (!r) throw notFound('Request not found');
    if (!isStaff(req.user) && !sameId(r.requestedBy, req.user._id)) throw forbidden();
    if (await Allocation.exists({ requestId: r._id, status: { $in: ['RESERVED', 'DISPATCHED'] } })) {
      throw conflict('Cancel or complete active allocations first');
    }
    if (r.status === 'FULFILLED' || r.status === 'CANCELLED') throw conflict(`Request is already ${r.status.toLowerCase()}`);
    r.status = 'CANCELLED';
    await r.save();
    await recordAudit({ actor: req.user, entityType: 'ResourceRequest', entityId: r._id, action: 'REQUEST_CANCELLED', summary: `Cancelled request for ${r.itemName}` });
    broadcastResource(null, { requestId: String(r._id) });
    ok(res, { request: serializeRequest(r) });
  },
);

// ======================= Allocations =======================
export const allocationsRouter = Router();
allocationsRouter.use(requireRole('NGO', ...STAFF_ROLES));

function serializeAllocation(a) {
  return {
    id: String(a._id),
    quantity: a.quantity,
    status: a.status,
    resource: a.resourceId?.itemName
      ? { id: String(a.resourceId._id), itemName: a.resourceId.itemName, unit: a.resourceId.unit, organizationId: String(a.resourceId.organizationId) }
      : { id: String(a.resourceId) },
    request: a.requestId?.itemName
      ? { id: String(a.requestId._id), itemName: a.requestId.itemName, destinationLabel: a.requestId.destinationLabel ?? null, requestedBy: String(a.requestId.requestedBy) }
      : { id: String(a.requestId) },
    allocatedBy: a.allocatedBy?.name ? { id: String(a.allocatedBy._id), name: a.allocatedBy.name } : null,
    dispatchedAt: a.dispatchedAt ?? null,
    receivedAt: a.receivedAt ?? null,
    createdAt: a.createdAt,
  };
}

allocationsRouter.get('/', validate({ query: z.object({ requestId: objectId.optional(), resourceId: objectId.optional() }) }), async (req, res) => {
  const filter = {};
  if (req.valid.query.requestId) filter.requestId = req.valid.query.requestId;
  if (req.valid.query.resourceId) filter.resourceId = req.valid.query.resourceId;
  if (req.user.role === 'NGO') {
    const orgResources = await Resource.find({ organizationId: orgIdOf(req.user) }).select('_id');
    const myRequests = await ResourceRequest.find({ $or: [{ requestedBy: req.user._id }, { organizationId: orgIdOf(req.user) }] }).select('_id');
    filter.$or = [{ resourceId: { $in: orgResources.map((r) => r._id) } }, { requestId: { $in: myRequests.map((r) => r._id) } }];
  }
  const items = await Allocation.find(filter).sort({ createdAt: -1 }).limit(100).populate('resourceId').populate('requestId').populate('allocatedBy', 'name');
  ok(res, { items: items.map(serializeAllocation) });
});

allocationsRouter.post(
  '/',
  validate({ body: z.object({ resourceId: objectId, requestId: objectId, quantity: z.number().int().min(1).max(10_000_000) }).strict() }),
  async (req, res) => {
    const allocation = await createAllocation(req.valid.body, req.user);
    await allocation.populate(['resourceId', 'requestId', { path: 'allocatedBy', select: 'name' }]);
    ok(res, { allocation: serializeAllocation(allocation) }, 201);
  },
);

allocationsRouter.patch(
  '/:id/status',
  validate({ params: idParams, body: z.object({ status: z.enum(['DISPATCHED', 'RECEIVED', 'CANCELLED']) }).strict() }),
  async (req, res) => {
    const updated = await changeAllocationStatus(req.valid.params.id, req.valid.body.status, req.user);
    await updated.populate(['resourceId', 'requestId', { path: 'allocatedBy', select: 'name' }]);
    ok(res, { allocation: serializeAllocation(updated) });
  },
);
