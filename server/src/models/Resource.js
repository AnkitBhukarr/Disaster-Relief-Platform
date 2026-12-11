import mongoose from 'mongoose';
import { ALLOCATION_STATUS, REQUEST_STATUS, RESOURCE_STATUS, URGENCY } from '../constants.js';
import { pointSchema } from './point.js';

const resourceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    itemName: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, trim: true, maxlength: 40, default: 'OTHER' },
    quantityAvailable: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, trim: true, maxlength: 20 },
    location: { type: pointSchema, required: true },
    locationLabel: { type: String, trim: true, maxlength: 200 },
    availabilityStart: Date,
    availabilityEnd: Date,
    status: { type: String, enum: RESOURCE_STATUS, default: 'AVAILABLE' },
    // When a person last confirmed the stock count; the UI shows this instead of claiming stock is present.
    stockConfirmedAt: { type: Date, default: Date.now },
    stockConfirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
resourceSchema.index({ location: '2dsphere' });
resourceSchema.index({ itemName: 1, status: 1 });

const resourceRequestSchema = new mongoose.Schema(
  {
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report' },
    itemName: { type: String, required: true, trim: true, maxlength: 80 },
    quantityNeeded: { type: Number, required: true, min: 1 },
    quantityAllocated: { type: Number, default: 0, min: 0 },
    quantityReceived: { type: Number, default: 0, min: 0 },
    unit: { type: String, required: true, trim: true, maxlength: 20 },
    destination: { type: pointSchema, required: true },
    destinationLabel: { type: String, trim: true, maxlength: 200 },
    urgency: { type: String, enum: URGENCY, default: 'MEDIUM' },
    status: { type: String, enum: REQUEST_STATUS, default: 'OPEN' },
  },
  { timestamps: true },
);
resourceRequestSchema.index({ status: 1, urgency: 1, createdAt: -1 });

const allocationSchema = new mongoose.Schema(
  {
    resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource', required: true },
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceRequest', required: true },
    quantity: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ALLOCATION_STATUS, default: 'RESERVED' },
    allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    dispatchedAt: Date,
    receivedAt: Date,
    receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelledAt: Date,
  },
  { timestamps: true },
);
allocationSchema.index({ requestId: 1 });
allocationSchema.index({ resourceId: 1 });

export const Resource = mongoose.model('Resource', resourceSchema);
export const ResourceRequest = mongoose.model('ResourceRequest', resourceRequestSchema);
export const Allocation = mongoose.model('Allocation', allocationSchema);
