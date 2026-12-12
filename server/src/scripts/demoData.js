import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  Allocation,
  AuditEvent,
  Notification,
  Organization,
  Report,
  Resource,
  ResourceRequest,
  Task,
  User,
} from '../models/index.js';
import { computePriority } from '../modules/reports/priority.js';
import { clearImages } from '../modules/uploads/storage.js';
import { generateReferenceCode } from '../utils/referenceCode.js';
import { toPoint } from '../utils/geo.js';

// Local development only. Never reuse these credentials anywhere real.
export const DEMO_PASSWORD = 'Demo@1234';
export const DEMO_ACCOUNTS = [
  { key: 'admin', name: 'Aditi Admin', email: 'admin@demo.local', role: 'ADMIN' },
  { key: 'coordinator', name: 'Kiran Coordinator', email: 'coordinator@demo.local', role: 'COORDINATOR' },
  { key: 'responder1', name: 'Asha Volunteer', email: 'responder1@demo.local', role: 'RESPONDER', org: 'volunteers' },
  { key: 'responder2', name: 'Ravi Volunteer', email: 'responder2@demo.local', role: 'RESPONDER', org: 'volunteers' },
  { key: 'ngo', name: 'Meera (Relief Aid Network)', email: 'ngo@demo.local', role: 'NGO', org: 'relief' },
  { key: 'reporter', name: 'Sunil Resident', email: 'reporter@demo.local', role: 'REPORTER' },
];

const minutesAgo = (m) => new Date(Date.now() - m * 60 * 1000);

// Coordinates are fictional demo points around the example region in the brief ([lng, lat]).
const P = {
  hall: toPoint(75.1205, 27.6712),
  clinic: toPoint(75.1342, 27.6631),
  school: toPoint(75.1088, 27.6804),
  river: toPoint(75.1451, 27.6559),
  camp: toPoint(75.1263, 27.6889),
  bridge: toPoint(75.0991, 27.6593),
  market: toPoint(75.1177, 27.6648),
  warehouse: toPoint(75.1302, 27.6745),
  depot: toPoint(75.1019, 27.6722),
};

export async function clearAll() {
  // AuditEvent is append-only in the app; demo reset bypasses the guard via the raw collection.
  await Promise.all([
    User.deleteMany({}),
    Organization.deleteMany({}),
    Report.deleteMany({}),
    Task.deleteMany({}),
    Resource.deleteMany({}),
    ResourceRequest.deleteMany({}),
    Allocation.deleteMany({}),
    Notification.deleteMany({}),
    AuditEvent.collection.deleteMany({}),
    clearImages(),
  ]);
}

// True when the database has no accounts and no reports, i.e. a brand-new deployment.
export async function isDatabaseEmpty() {
  const [users, reports] = await Promise.all([User.estimatedDocumentCount(), Report.estimatedDocumentCount()]);
  return users === 0 && reports === 0;
}

// First-boot helper for hosted demos (SEED_DEMO_IF_EMPTY=true). Never touches a database that
// already holds data, so restarts and redeploys keep whatever the demo has accumulated.
export async function seedDemoIfEmpty() {
  if (!(await isDatabaseEmpty())) return null;
  return seedDemoData();
}

export async function seedDemoData() {
  await clearAll();
  await Promise.all([User, Report, Task, Resource, ResourceRequest, Allocation, AuditEvent, Notification].map((m) => m.syncIndexes()));

  const orgs = {
    relief: await Organization.create({ name: 'Relief Aid Network', type: 'NGO', isVerified: true, description: 'Demo NGO distributing water, food and blankets.' }),
    foodbank: await Organization.create({ name: 'Community Food Bank', type: 'NGO', isVerified: true }),
    volunteers: await Organization.create({ name: 'Neighbourhood Volunteer Team', type: 'COMMUNITY', isVerified: false }),
  };

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const u = {};
  for (const a of DEMO_ACCOUNTS) {
    u[a.key] = await User.create({ name: a.name, email: a.email, role: a.role, passwordHash, organizationId: a.org ? orgs[a.org]._id : undefined });
  }

  const audit = (actor, entityType, entityId, action, summary, createdAt, extra = {}) =>
    AuditEvent.create({ actorId: actor?._id ?? null, actorRole: actor?.role ?? 'PUBLIC', actorOrganizationId: actor?.organizationId, entityType, entityId, action, summary, createdAt, ...extra });

  const mkReport = async (data, minutes) => {
    const createdAt = minutesAgo(minutes);
    const r = await Report.create({ referenceCode: generateReferenceCode(), createdAt, updatedAt: createdAt, ...data });
    await audit(data.createdBy ? u.reporter : null, 'Report', r._id, 'REPORT_CREATED', `New ${r.category} report ${r.referenceCode} (${r.urgency})`, createdAt);
    return r;
  };
  const priority = (urgency, criteria) => ({ priorityCriteria: criteria, priorityScore: computePriority(urgency, criteria).score });
  const verify = (minutes) => ({ verifiedBy: u.coordinator._id, verifiedAt: minutesAgo(minutes), reviewedBy: u.coordinator._id, reviewedAt: minutesAgo(minutes) });

  // 1. Deliberately UNVERIFIED — demonstrates trust labels.
  const water = await mkReport(
    {
      createdBy: u.reporter._id,
      category: 'WATER',
      title: 'Drinking water needed near community hall',
      description: 'Several households report no clean drinking water since the flood reached the pumping station.',
      urgency: 'HIGH',
      peopleAffected: 40,
      location: P.hall,
      locationLabel: 'Community hall area',
      contactName: 'Sunil',
      contactPhone: '+00 0000 000000',
      contactVisibility: 'COORDINATORS_ONLY',
      status: 'PENDING_REVIEW',
    },
    25,
  );

  // 2. Anonymous, also unverified.
  await mkReport(
    {
      category: 'EVACUATION',
      title: 'Help needed moving residents from low-lying lane',
      description: 'Water is rising in the lane behind the market. A few older residents may need help leaving.',
      urgency: 'HIGH',
      location: P.market,
      locationLabel: 'Lane behind the market',
      contactVisibility: 'NONE',
      status: 'PENDING_REVIEW',
    },
    12,
  );

  // 3. Verified, not yet assigned — ready to assign live in the demo.
  const medical = await mkReport(
    {
      category: 'MEDICAL',
      title: 'Elderly resident needs insulin supply',
      description: 'Pharmacy is closed due to flooding. Resident has two days of insulin left.',
      urgency: 'CRITICAL',
      peopleAffected: 1,
      location: P.clinic,
      locationLabel: 'Near the health sub-centre',
      contactVisibility: 'COORDINATORS_AND_ASSIGNED_RESPONDER',
      contactName: 'Neighbour (demo)',
      contactPhone: '+00 0000 000001',
      status: 'VERIFIED',
      ...verify(40),
      ...priority('CRITICAL', { threatToLife: true, peopleAtRisk: 1, timeSensitive: true, vulnerablePeople: true, resourceNeed: true }),
    },
    55,
  );
  await audit(u.coordinator, 'Report', medical._id, 'REPORT_VERIFIED', `${medical.referenceCode}: PENDING_REVIEW → VERIFIED`, minutesAgo(40));

  // 4. Assigned to responder1, waiting to be accepted — the responder demo task.
  const shelter = await mkReport(
    {
      createdBy: u.reporter._id,
      category: 'SHELTER',
      title: 'Family of five displaced by flooding',
      description: 'House is flooded. Family including two children needs temporary shelter tonight.',
      urgency: 'HIGH',
      peopleAffected: 5,
      location: P.school,
      locationLabel: 'Behind the government school',
      contactVisibility: 'COORDINATORS_AND_ASSIGNED_RESPONDER',
      contactName: 'Sunil',
      contactPhone: '+00 0000 000002',
      status: 'ASSIGNED',
      assignedTo: u.responder1._id,
      assignedOrganizationId: orgs.volunteers._id,
      ...verify(30),
      ...priority('HIGH', { threatToLife: false, peopleAtRisk: 5, timeSensitive: true, vulnerablePeople: true, resourceNeed: true }),
    },
    70,
  );
  const shelterTask = await Task.create({
    reportId: shelter._id,
    assignedTo: u.responder1._id,
    organizationId: orgs.volunteers._id,
    assignedBy: u.coordinator._id,
    status: 'ASSIGNED',
    notes: [{ authorId: u.coordinator._id, authorRole: 'COORDINATOR', status: 'ASSIGNED', text: 'Please check what the family needs and coordinate with the school caretaker.', createdAt: minutesAgo(28) }],
    createdAt: minutesAgo(28),
  });
  shelter.activeTaskId = shelterTask._id;
  await shelter.save();
  await audit(u.coordinator, 'Report', shelter._id, 'REPORT_VERIFIED', `${shelter.referenceCode}: PENDING_REVIEW → VERIFIED`, minutesAgo(30));
  await audit(u.coordinator, 'Report', shelter._id, 'REPORT_ASSIGNED', `${shelter.referenceCode} assigned to ${u.responder1.name}`, minutesAgo(28));
  await Notification.create({ userId: u.responder1._id, type: 'TASK_ASSIGNED', title: `New task: ${shelter.title}`, body: `SHELTER · HIGH · ${shelter.locationLabel}`, relatedEntityType: 'Task', relatedEntityId: shelterTask._id, createdAt: minutesAgo(28) });

  // 5. In progress — responder2 en route.
  const rescue = await mkReport(
    {
      category: 'RESCUE',
      title: 'Two people stranded on a rooftop near the river',
      description: 'Two adults on the roof of a single-storey house. Water around the building is waist deep.',
      urgency: 'CRITICAL',
      peopleAffected: 2,
      location: P.river,
      locationLabel: 'River bank, east side',
      contactVisibility: 'COORDINATORS_ONLY',
      status: 'ASSIGNED',
      assignedTo: u.responder2._id,
      ...verify(90),
      ...priority('CRITICAL', { threatToLife: true, peopleAtRisk: 2, timeSensitive: true, vulnerablePeople: false, resourceNeed: false }),
    },
    100,
  );
  const rescueTask = await Task.create({
    reportId: rescue._id,
    assignedTo: u.responder2._id,
    organizationId: orgs.volunteers._id,
    assignedBy: u.coordinator._id,
    status: 'EN_ROUTE',
    acceptedAt: minutesAgo(80),
    notes: [
      { authorId: u.responder2._id, authorRole: 'RESPONDER', status: 'ACCEPTED', text: 'Task accepted', createdAt: minutesAgo(80) },
      { authorId: u.responder2._id, authorRole: 'RESPONDER', status: 'EN_ROUTE', text: 'Coordinating with the trained boat team; staying on the dry side of the road.', createdAt: minutesAgo(70) },
    ],
    createdAt: minutesAgo(85),
  });
  rescue.activeTaskId = rescueTask._id;
  await rescue.save();
  await audit(u.responder2, 'Task', rescueTask._id, 'TASK_ACCEPTED', `${rescue.referenceCode} accepted by ${u.responder2.name}`, minutesAgo(80));
  await audit(u.responder2, 'Task', rescueTask._id, 'TASK_EN_ROUTE', `${rescue.referenceCode}: ACCEPTED → EN_ROUTE`, minutesAgo(70));

  // 6. Resolved.
  const food = await mkReport(
    {
      category: 'FOOD',
      title: 'Food kits needed at relief camp',
      description: 'About 60 people at the school relief camp need dry rations for two days.',
      urgency: 'MEDIUM',
      peopleAffected: 60,
      location: P.camp,
      locationLabel: 'Relief camp, north school',
      contactVisibility: 'COORDINATORS_ONLY',
      status: 'RESOLVED',
      assignedTo: u.ngo._id,
      resolvedAt: minutesAgo(130),
      ...verify(200),
      ...priority('MEDIUM', { peopleAtRisk: 60, resourceNeed: true }),
    },
    240,
  );
  const foodTask = await Task.create({
    reportId: food._id,
    assignedTo: u.ngo._id,
    organizationId: orgs.relief._id,
    assignedBy: u.coordinator._id,
    status: 'RESOLVED',
    acceptedAt: minutesAgo(190),
    completedAt: minutesAgo(130),
    completionNote: '60 food kits handed to the camp coordinator.',
    notes: [{ authorId: u.ngo._id, authorRole: 'NGO', status: 'RESOLVED', text: '60 food kits handed to the camp coordinator.', createdAt: minutesAgo(130) }],
    createdAt: minutesAgo(195),
  });
  await audit(u.ngo, 'Task', foodTask._id, 'TASK_RESOLVED', `${food.referenceCode}: ON_SCENE → RESOLVED`, minutesAgo(130));

  // 7. Needs more information.
  const road = await mkReport(
    {
      createdBy: u.reporter._id,
      category: 'INFRASTRUCTURE',
      title: 'Road blocked by fallen tree',
      description: 'Large tree across the road near the old bridge.',
      urgency: 'MEDIUM',
      location: P.bridge,
      locationLabel: 'Old bridge road',
      contactVisibility: 'COORDINATORS_ONLY',
      status: 'NEEDS_INFO',
      reviewedBy: u.coordinator._id,
      reviewedAt: minutesAgo(45),
      reviewReason: 'Which side of the bridge? Is the road fully blocked or passable on foot?',
    },
    60,
  );
  await audit(u.coordinator, 'Report', road._id, 'REPORT_NEEDS_INFO', `${road.referenceCode}: PENDING_REVIEW → NEEDS_INFO`, minutesAgo(45));

  // Resources
  const resources = await Resource.insertMany([
    { organizationId: orgs.relief._id, createdBy: u.ngo._id, itemName: 'Drinking water', category: 'WATER', quantityAvailable: 800, unit: 'litres', location: P.warehouse, locationLabel: 'Relief Aid Network warehouse', status: 'AVAILABLE', stockConfirmedAt: minutesAgo(35), stockConfirmedBy: u.ngo._id },
    { organizationId: orgs.relief._id, createdBy: u.ngo._id, itemName: 'Food kits', category: 'FOOD', quantityAvailable: 120, unit: 'kits', location: P.warehouse, locationLabel: 'Relief Aid Network warehouse', status: 'AVAILABLE', stockConfirmedAt: minutesAgo(35), stockConfirmedBy: u.ngo._id },
    { organizationId: orgs.foodbank._id, createdBy: u.coordinator._id, itemName: 'Blankets', category: 'SHELTER', quantityAvailable: 200, unit: 'pieces', location: P.depot, locationLabel: 'Community Food Bank depot', status: 'AVAILABLE', stockConfirmedAt: minutesAgo(90), stockConfirmedBy: u.coordinator._id },
    { organizationId: orgs.relief._id, createdBy: u.ngo._id, itemName: 'First-aid kits', category: 'MEDICAL', quantityAvailable: 12, unit: 'kits', location: P.warehouse, locationLabel: 'Relief Aid Network warehouse', status: 'LOW', stockConfirmedAt: minutesAgo(35), stockConfirmedBy: u.ngo._id },
  ]);
  const foodKits = resources[1];

  const request = await ResourceRequest.create({
    requestedBy: u.coordinator._id,
    itemName: 'Food kits',
    quantityNeeded: 50,
    quantityAllocated: 20,
    unit: 'kits',
    destination: P.camp,
    destinationLabel: 'Relief camp, north school',
    urgency: 'HIGH',
    status: 'PARTIALLY_FULFILLED',
  });
  await ResourceRequest.create({
    requestedBy: u.ngo._id,
    organizationId: orgs.relief._id,
    itemName: 'Blankets',
    quantityNeeded: 40,
    unit: 'pieces',
    destination: P.school,
    destinationLabel: 'Government school shelter',
    urgency: 'MEDIUM',
    status: 'OPEN',
  });
  const allocation = await Allocation.create({ resourceId: foodKits._id, requestId: request._id, quantity: 20, status: 'RESERVED', allocatedBy: u.coordinator._id });
  // Stock above already reflects reservation (140 listed − 20 reserved = 120).
  await audit(u.coordinator, 'Allocation', allocation._id, 'ALLOCATION_CREATED', 'Reserved 20 kits of Food kits for request (Food kits)', minutesAgo(20));

  return {
    accounts: DEMO_ACCOUNTS.map(({ email, role }) => ({ email, role })),
    password: DEMO_PASSWORD,
    reports: await Report.countDocuments(),
    tasks: await Task.countDocuments(),
    resources: await Resource.countDocuments(),
    unverifiedReference: water.referenceCode,
  };
}

export const isConnected = () => mongoose.connection.readyState === 1;
