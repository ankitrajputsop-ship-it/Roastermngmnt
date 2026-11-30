const { Schema, model } = require('mongoose');

const settingsSchema = new Schema(
  {
    _id: { type: String, default: 'singleton' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    weekStartsOn: { type: Number, default: 1 },
    defaultWeeklyOffDays: { type: [Number], default: [0, 6] },
    minRestHours: { type: Number, default: 11 },
    punchWindowBeforeMinutes: { type: Number, default: 60 },
    punchWindowAfterMinutes: { type: Number, default: 240 },
    autoAbsentOffsetMinutes: { type: Number, default: 15 },
    missingPunchOutReminderMinutes: { type: Number, default: 30 },
    maxSessionHours: { type: Number, default: 16 },
    halfDayThresholdPercent: { type: Number, default: 50 },
    earlyDepartureThresholdMinutes: { type: Number, default: 0 },
    overtimeThresholdMinutes: { type: Number, default: 15 },
    exportMaxRows: { type: Number, default: 50000 },
    rosterRetentionMonths: { type: Number, default: 24 },
    notificationRetentionDays: { type: Number, default: 90 },
    emailEnabled: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = model('OrgSettings', settingsSchema);
