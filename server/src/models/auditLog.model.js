const { Schema, model } = require('mongoose');

/** Append-only audit trail. No update or delete path exists. */
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: String,
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId },
    department: { type: Schema.Types.ObjectId, ref: 'Department' },
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    changedFields: { type: [String], default: [] },
    reason: String,
    ip: String,
    userAgent: String,
    requestId: String,
    at: { type: Date, default: Date.now },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ entityType: 1, entityId: 1, at: -1 });
auditLogSchema.index({ actor: 1, at: -1 });
auditLogSchema.index({ action: 1, at: -1 });
auditLogSchema.index({ department: 1, at: -1 });
auditLogSchema.index({ at: -1 });

module.exports = model('AuditLog', auditLogSchema);
