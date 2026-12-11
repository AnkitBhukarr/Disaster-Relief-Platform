import mongoose from 'mongoose';
import { CATEGORIES, CONTACT_VISIBILITY, REPORT_STATUS_LIST, URGENCY } from '../constants.js';
import { pointSchema } from './point.js';

const priorityCriteriaSchema = new mongoose.Schema(
  {
    threatToLife: { type: Boolean, default: false },
    peopleAtRisk: { type: Number, min: 0, max: 100000, default: 0 },
    timeSensitive: { type: Boolean, default: false },
    vulnerablePeople: { type: Boolean, default: false },
    resourceNeed: { type: Boolean, default: false },
  },
  { _id: false },
);

const internalNoteSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const reportSchema = new mongoose.Schema(
  {
    referenceCode: { type: String, required: true, unique: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // null for anonymous reports
    category: { type: String, enum: CATEGORIES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    urgency: { type: String, enum: URGENCY, required: true },
    urgencyRank: { type: Number, min: 0, max: 3 }, // derived, used for sorting
    peopleAffected: { type: Number, min: 0, max: 100000 },
    status: { type: String, enum: REPORT_STATUS_LIST, default: 'PENDING_REVIEW', required: true },
    location: { type: pointSchema, required: true },
    locationLabel: { type: String, trim: true, maxlength: 200 },
    images: [{ type: String }], // private stored file names, served through an authorized route
    contactName: { type: String, trim: true, maxlength: 100 },
    contactPhone: { type: String, trim: true, maxlength: 30 },
    contactVisibility: { type: String, enum: CONTACT_VISIBILITY, default: 'COORDINATORS_ONLY' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedOrganizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    activeTaskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    reviewReason: { type: String, maxlength: 500 }, // shown to reporter for NEEDS_INFO / REJECTED
    duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Report' },
    priorityCriteria: priorityCriteriaSchema,
    priorityScore: { type: Number, min: 0, max: 100 },
    internalNotes: [internalNoteSchema],
    resolvedAt: Date,
  },
  { timestamps: true },
);

reportSchema.pre('validate', function setUrgencyRank() {
  this.urgencyRank = URGENCY.indexOf(this.urgency);
});

reportSchema.index({ location: '2dsphere' });
reportSchema.index({ status: 1, priorityScore: -1, urgencyRank: -1, createdAt: -1 });
reportSchema.index({ status: 1, urgency: 1, createdAt: -1 });
reportSchema.index({ createdBy: 1, createdAt: -1 });

export const Report = mongoose.model('Report', reportSchema);
