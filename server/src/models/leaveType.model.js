const { Schema, model } = require('mongoose');

const leaveTypeSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    isPaid: { type: Boolean, default: true },
    annualAllocation: { type: Number, default: 0, min: 0 },
    carryForwardEnabled: { type: Boolean, default: false },
    carryForwardCap: { type: Number, default: 0, min: 0 },
    maxDaysPerRequest: { type: Number, default: 30, min: 1 },
    maxConsecutiveDays: Number,
    minNoticeDays: { type: Number, default: 0, min: 0 },
    maxBackdateDays: { type: Number, default: 0, min: 0 },
    requiresDocument: { type: Boolean, default: false },
    requiresDocumentAfterDays: { type: Number, default: 2 },
    excludeHolidays: { type: Boolean, default: true },
    excludeWeeklyOffs: { type: Boolean, default: true },
    allowHalfDay: { type: Boolean, default: false },
    balanceTracked: { type: Boolean, default: true },
    colour: { type: String, default: '#0EA5E9' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true }
);

leaveTypeSchema.index({ status: 1, isDeleted: 1 });

module.exports = model('LeaveType', leaveTypeSchema);

