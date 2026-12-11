import { ALLOCATION_TRANSITIONS, SOCKET_EVENTS, STAFF_ROLES } from '../../constants.js';
import { orgIdOf } from '../../middleware/auth.js';
import { Allocation, Resource, ResourceRequest } from '../../models/index.js';
import { emit, rooms } from '../../realtime/index.js';
import { badRequest, conflict, forbidden, invalidTransition, notFound } from '../../utils/http.js';
import { sameId } from '../../utils/ids.js';
import { recordAudit } from '../audit/service.js';
import { notify } from '../notifications/service.js';

const isStaff = (u) => STAFF_ROLES.includes(u.role);

export function assertCanManageResource(user, resource) {
  if (isStaff(user)) return;
  if (user.role === 'NGO' && sameId(orgIdOf(user), resource.organizationId)) return;
  throw forbidden('You can only manage your own organization’s resources');
}

export function resourceStatusFor(qty, current) {
  if (current === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (qty <= 0) return 'DEPLETED';
  return current === 'DEPLETED' ? 'AVAILABLE' : current || 'AVAILABLE';
}

export function requestStatusFor(r) {
  if (r.status === 'CANCELLED') return 'CANCELLED';
  if (r.quantityReceived >= r.quantityNeeded) return 'FULFILLED';
  if (r.quantityAllocated > 0 || r.quantityReceived > 0) return 'PARTIALLY_FULFILLED';
  return 'OPEN';
}

export function broadcastResource(resource, extra = {}) {
  const targets = [rooms.role('COORDINATOR'), rooms.role('ADMIN'), rooms.role('NGO')];
  emit(targets, SOCKET_EVENTS.RESOURCE_UPDATED, {
    resourceId: resource ? String(resource._id) : null,
    quantityAvailable: resource?.quantityAvailable,
    status: resource?.status,
    ...extra,
  });
}

async function syncRequestStatus(requestId) {
  const r = await ResourceRequest.findById(requestId);
  if (!r) return null;
  const status = requestStatusFor(r);
  if (status !== r.status) {
    r.status = status;
    await r.save();
  }
  return r;
}

async function syncResourceStatus(resourceId) {
  const res = await Resource.findById(resourceId);
  if (!res) return null;
  const status = resourceStatusFor(res.quantityAvailable, res.status);
  if (status !== res.status) {
    res.status = status;
    await res.save();
  }
  return res;
}

export async function createAllocation({ resourceId, requestId, quantity }, actor) {
  const [resource, request] = await Promise.all([Resource.findById(resourceId), ResourceRequest.findById(requestId)]);
  if (!resource) throw notFound('Resource not found');
  if (!request) throw notFound('Request not found');
  assertCanManageResource(actor, resource);
  if (resource.unit.toLowerCase() !== request.unit.toLowerCase()) {
    throw badRequest(`Units differ (${resource.unit} vs ${request.unit})`);
  }
  if (['FULFILLED', 'CANCELLED'].includes(request.status)) throw conflict(`Request is ${request.status.toLowerCase()}`);
  if (resource.status === 'UNAVAILABLE') throw conflict('Resource is marked unavailable');
  if (await Allocation.exists({ resourceId, requestId, status: { $in: ['RESERVED', 'DISPATCHED'] } })) {
    throw conflict('An active allocation from this resource to this request already exists');
  }

  // 1) Reserve against the request without exceeding what was asked for.
  const reservedReq = await ResourceRequest.findOneAndUpdate(
    {
      _id: requestId,
      status: { $in: ['OPEN', 'PARTIALLY_FULFILLED'] },
      $expr: { $lte: [{ $add: ['$quantityAllocated', quantity] }, '$quantityNeeded'] },
    },
    { $inc: { quantityAllocated: quantity } },
    { new: true },
  );
  if (!reservedReq) {
    throw conflict('Allocation would exceed the quantity requested', {
      remaining: Math.max(request.quantityNeeded - request.quantityAllocated, 0),
    });
  }

  // 2) Decrement stock atomically; never below zero.
  const updatedRes = await Resource.findOneAndUpdate(
    { _id: resourceId, quantityAvailable: { $gte: quantity }, status: { $ne: 'UNAVAILABLE' } },
    { $inc: { quantityAvailable: -quantity } },
    { new: true },
  );
  if (!updatedRes) {
    await ResourceRequest.updateOne({ _id: requestId }, { $inc: { quantityAllocated: -quantity } });
    throw conflict('Not enough stock available', { available: resource.quantityAvailable });
  }

  const allocation = await Allocation.create({ resourceId, requestId, quantity, allocatedBy: actor._id, status: 'RESERVED' });
  const [res, req] = await Promise.all([syncResourceStatus(resourceId), syncRequestStatus(requestId)]);

  await recordAudit({
    actor,
    entityType: 'Allocation',
    entityId: allocation._id,
    action: 'ALLOCATION_CREATED',
    summary: `Reserved ${quantity} ${resource.unit} of ${resource.itemName} for request (${request.itemName})`,
    before: { stock: resource.quantityAvailable },
    after: { stock: res.quantityAvailable, requestStatus: req.status },
  });
  if (!sameId(request.requestedBy, actor._id)) {
    await notify([request.requestedBy], {
      type: 'ALLOCATION',
      title: `${quantity} ${resource.unit} of ${resource.itemName} reserved for your request`,
      body: 'Not delivered yet — confirm receipt when it arrives.',
      relatedEntityType: 'ResourceRequest',
      relatedEntityId: request._id,
    });
  }
  broadcastResource(res, { requestId: String(requestId) });
  return allocation;
}

export async function changeAllocationStatus(id, status, actor) {
  const allocation = await Allocation.findById(id);
  if (!allocation) throw notFound('Allocation not found');
  const [resource, request] = await Promise.all([Resource.findById(allocation.resourceId), ResourceRequest.findById(allocation.requestId)]);
  if (!ALLOCATION_TRANSITIONS[allocation.status]?.includes(status)) throw invalidTransition(allocation.status, status);

  if (status === 'RECEIVED') {
    // Only the requester (or their org) or a coordinator can confirm receipt.
    const ok =
      isStaff(actor) ||
      sameId(request?.requestedBy, actor._id) ||
      (request?.organizationId && sameId(request.organizationId, orgIdOf(actor)));
    if (!ok) throw forbidden('Only the requester or a coordinator can confirm receipt');
  } else {
    assertCanManageResource(actor, resource);
  }

  const now = new Date();
  const set = { status };
  if (status === 'DISPATCHED') set.dispatchedAt = now;
  if (status === 'RECEIVED') Object.assign(set, { receivedAt: now, receivedBy: actor._id });
  if (status === 'CANCELLED') set.cancelledAt = now;

  const updated = await Allocation.findOneAndUpdate({ _id: id, status: allocation.status }, { $set: set }, { new: true });
  if (!updated) throw conflict('Allocation was changed by someone else. Refresh and try again.');

  if (status === 'CANCELLED') {
    await Resource.updateOne({ _id: allocation.resourceId }, { $inc: { quantityAvailable: allocation.quantity } });
    await ResourceRequest.updateOne({ _id: allocation.requestId }, { $inc: { quantityAllocated: -allocation.quantity } });
  }
  if (status === 'RECEIVED') {
    await ResourceRequest.updateOne({ _id: allocation.requestId }, { $inc: { quantityReceived: allocation.quantity } });
  }
  const [res, req] = await Promise.all([syncResourceStatus(allocation.resourceId), syncRequestStatus(allocation.requestId)]);

  await recordAudit({
    actor,
    entityType: 'Allocation',
    entityId: updated._id,
    action: `ALLOCATION_${status}`,
    summary: `${allocation.quantity} ${resource?.unit ?? ''} ${resource?.itemName ?? ''}: ${allocation.status} → ${status}`,
    before: { status: allocation.status },
    after: { status, requestStatus: req?.status, stock: res?.quantityAvailable },
  });
  broadcastResource(res, { requestId: String(allocation.requestId), allocationId: String(updated._id) });
  return updated;
}
