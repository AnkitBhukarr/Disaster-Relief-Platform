import mongoose from 'mongoose';

// Append-only: the application never updates or deletes audit events.
const auditEventSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // null = anonymous public reporter
    actorRole: { type: String, default: 'PUBLIC' },
    actorOrganizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    entityType: { type: String, required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    summary: { type: String, maxlength: 300 },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditEventSchema.index({ createdAt: -1 });
auditEventSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditEventSchema.index({ actorId: 1, createdAt: -1 });

for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditEventSchema.pre(op, function blockMutation() {
    if (!this.getOptions?.().allowAuditPurge) throw new Error('Audit events are append-only');
  });
}

export const AuditEvent = mongoose.model('AuditEvent', auditEventSchema);
