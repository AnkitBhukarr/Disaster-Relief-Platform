import { Router } from 'express';
import { ACTIVE_TASK_STATUSES, CATEGORIES, REPORT_STATUS_LIST, STAFF_ROLES, TASK_STATUS_LIST, URGENCY } from '../../constants.js';
import { requireRole } from '../../middleware/auth.js';
import { AuditEvent, Report, Resource, ResourceRequest, Task } from '../../models/index.js';
import { ok } from '../../utils/http.js';
import { serializeAudit } from '../audit/service.js';

export const dashboardRouter = Router();

const toCounts = (rows, keys) => Object.fromEntries(keys.map((k) => [k, rows.find((r) => r._id === k)?.count ?? 0]));

// Every number here comes from the database at request time — nothing is hard-coded.
dashboardRouter.get('/summary', requireRole(...STAFF_ROLES), async (_req, res) => {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [byStatus, byCategory, byUrgency, taskByStatus, activeResponders, received24h, resources, openRequests, recent] =
    await Promise.all([
      Report.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Report.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
      Report.aggregate([
        { $match: { status: { $in: ['PENDING_REVIEW', 'VERIFIED', 'ASSIGNED', 'NEEDS_INFO'] } } },
        { $group: { _id: '$urgency', count: { $sum: 1 } } },
      ]),
      Task.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Task.distinct('assignedTo', { status: { $in: ACTIVE_TASK_STATUSES.filter((s) => s !== 'ASSIGNED') }, assignedTo: { $ne: null } }),
      Report.countDocuments({ createdAt: { $gte: since24h } }),
      Resource.aggregate([
        { $group: { _id: { item: '$itemName', unit: '$unit' }, quantity: { $sum: '$quantityAvailable' }, listings: { $sum: 1 }, lastConfirmedAt: { $max: '$stockConfirmedAt' } } },
        { $sort: { '_id.item': 1 } },
      ]),
      ResourceRequest.countDocuments({ status: { $in: ['OPEN', 'PARTIALLY_FULFILLED'] } }),
      AuditEvent.find().sort({ createdAt: -1 }).limit(15).populate('actorId', 'name role'),
    ]);

  const reportsByStatus = toCounts(byStatus, REPORT_STATUS_LIST);
  const tasksByStatus = toCounts(taskByStatus, TASK_STATUS_LIST);
  const totalReports = Object.values(reportsByStatus).reduce((a, b) => a + b, 0);

  ok(res, {
    generatedAt: new Date(),
    kpis: {
      reportsReceived: totalReports,
      reportsLast24h: received24h,
      pendingReview: reportsByStatus.PENDING_REVIEW,
      // Reports a coordinator has verified at some point (verified, assigned, or resolved).
      verified: reportsByStatus.VERIFIED + reportsByStatus.ASSIGNED + reportsByStatus.RESOLVED,
      assigned: reportsByStatus.ASSIGNED,
      resolved: reportsByStatus.RESOLVED,
      activeResponders: activeResponders.length,
      openSupplyRequests: openRequests,
    },
    reportsByStatus,
    reportsByCategory: toCounts(byCategory, CATEGORIES),
    openReportsByUrgency: toCounts(byUrgency, URGENCY),
    tasksByStatus,
    resources: resources.map((r) => ({ itemName: r._id.item, unit: r._id.unit, quantity: r.quantity, listings: r.listings, lastConfirmedAt: r.lastConfirmedAt })),
    recentActivity: recent.map((e) => serializeAudit(e)),
  });
});
