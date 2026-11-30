const { Schema, model } = require('mongoose');

const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipientRole: String,
    department: { type: Schema.Types.ObjectId, ref: 'Department' },
    type: { type: String, required: true },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 500 },
    entityType: String,
    entityId: { type: Schema.Types.ObjectId },
    actionUrl: String,
    meta: Schema.Types.Mixed,
    priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH'], default: 'NORMAL' },
    readAt: Date,
    emailStatus: { type: String, enum: ['SKIPPED', 'QUEUED', 'SENT', 'FAILED'], default: 'SKIPPED' },
    idempotencyKey: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7776000 });

module.exports = model('Notification', notificationSchema);
