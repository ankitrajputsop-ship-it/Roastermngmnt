const { Schema, model } = require('mongoose');

const leaveBalanceSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true },
    allocated: { type: Number, default: 0, min: 0 },
    carriedForward: { type: Number, default: 0, min: 0 },
    used: { type: Number, default: 0, min: 0 },
    pending: { type: Number, default: 0, min: 0 },
    adjusted: { type: Number, default: 0 },
    lastAdjustedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastAdjustmentReason: String,
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

leaveBalanceSchema.virtual('available').get(function getAvailable() {
  return this.allocated + this.carriedForward + this.adjusted - this.used - this.pending;
});

leaveBalanceSchema.index({ employee: 1, leaveType: 1, year: 1 }, { unique: true });
leaveBalanceSchema.index({ employee: 1, year: 1 });

module.exports = model('LeaveBalance', leaveBalanceSchema);
