const { Schema, model } = require('mongoose');
const { CORRECTION_STATUS } = require('../config/constants');

const approvalStepSchema = new Schema(
  {
    step: Number,
    approverRole: String,
    approver: { type: Schema.Types.ObjectId, ref: 'Employee' },
    decision: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
    comment: String,
    assignedAt: Date,
    decidedAt: Date,
  },
  { _id: false }
);

const correctionSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    attendance: { type: Schema.Types.ObjectId, ref: 'Attendance', required: true },
    workDate: { type: String, required: true },
    type: { type: String, enum: ['IN', 'OUT', 'BOTH', 'MISSING_PUNCH_OUT', 'MISSING_PUNCH_IN'], required: true },
    originalValues: Schema.Types.Mixed,
    requestedInAt: Date,
    requestedOutAt: Date,
    reason: { type: String, required: true, minlength: 10, maxlength: 500 },
    attachmentId: { type: Schema.Types.ObjectId },
    status: { type: String, enum: Object.values(CORRECTION_STATUS), default: CORRECTION_STATUS.PENDING_MANAGER },
    currentStep: { type: Number, default: 0 },
    approvalSteps: { type: [approvalStepSchema], default: [] },
    appliedAt: Date,
  },
  { timestamps: true }
);

correctionSchema.index({ employee: 1, workDate: 1, status: 1 });
correctionSchema.index({ status: 1, createdAt: -1 });
correctionSchema.index({ department: 1, status: 1 });

module.exports = model('AttendanceCorrection', correctionSchema);
