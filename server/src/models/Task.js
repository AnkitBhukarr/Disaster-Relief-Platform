import mongoose from 'mongoose';
import { TASK_STATUS_LIST } from '../constants.js';

const taskNoteSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: String,
    status: String,
    text: { type: String, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const taskSchema = new mongoose.Schema(
  {
    reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true },
    // null while the task is open for any eligible responder to claim.
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: TASK_STATUS_LIST, default: 'ASSIGNED', required: true },
    notes: [taskNoteSchema],
    acceptedAt: Date,
    completedAt: Date,
    completionNote: { type: String, maxlength: 1000 },
  },
  { timestamps: true },
);

taskSchema.index({ assignedTo: 1, status: 1 });
taskSchema.index({ reportId: 1, status: 1 });
taskSchema.index({ status: 1, updatedAt: -1 });

export const Task = mongoose.model('Task', taskSchema);
