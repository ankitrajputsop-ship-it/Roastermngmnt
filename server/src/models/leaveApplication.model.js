const { Schema, model } = require('mongoose');
const { LEAVE_STATUS } = require('../config/constants');

const approvalStepSchema = new Schema(
  {
    step: Number,
    approverRole: String,
    approver: { type: Schema.Types.ObjectId, ref: 'Employee' },
    decision: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'SKIPPED'], default: 'PENDING' },
    comment: String,
    assignedAt: Date,
    decidedAt: Date,
    escalated: { type: Boolean, default: false },
    reassignedFrom: { type: Schema.Types.ObjectId, ref: 'Employee' },
  },
  { _id: false }
);

const leaveApplicationSchema = new Schema(
  {
    applicationNo: { type: String, required: true, unique: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    leaveType: { type: Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    fromDate: { type: String, required: true },
    toDate: { type: String, required: true },
    fromDateObj: { type: Date, required: true },
    toDateObj: { type: Date, required: true },
    totalDays: { type: Number, required: true, min: 0 },
    excludedDates: { type: [String], default: [] },
    isHalfDay: { type: Boolean, default: false },
    halfDaySession: { type: String, enum: ['FIRST_HALF', 'SECOND_HALF'] },
    reason: { type: String, required: true, minlength: 10, maxlength: 1000 },
    documentFileId: { type: Schema.Types.ObjectId },
    status: { type: String, enum: Object.values(LEAVE_STATUS), default: LEAVE_STATUS.PENDING_MANAGER },
    currentStep: { type: Number, default: 0 },
    approvalSteps: { type: [approvalStepSchema], default: [] },
    managerDecision: Schema.Types.Mixed,
    adminDecision: Schema.Types.Mixed,
    balanceReserved: { type: Number, default: 0 },
    balanceCommittedAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User' },
    cancelledAt: Date,
    cancelReason: String,
    attendanceBackfilledAt: Date,
    rosterConflictRaised: { type: Boolean, default: false },
  },
  { timestamps: true }
);

leaveApplicationSchema.index({ employee: 1, status: 1, fromDateObj: -1 });
leaveApplicationSchema.index({ status: 1, createdAt: -1 });
leaveApplicationSchema.index({ department: 1, status: 1 });
leaveApplicationSchema.index({ fromDateObj: 1, toDateObj: 1 });
leaveApplicationSchema.index({ 'approvalSteps.approver': 1, status: 1 });

module.exports = model('LeaveApplication', leaveApplicationSchema);
