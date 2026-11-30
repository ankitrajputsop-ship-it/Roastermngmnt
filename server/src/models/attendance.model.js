const { Schema, model } = require('mongoose');
const { ATT_STATUS } = require('../config/constants');

const sessionSchema = new Schema(
  {
    inAt: { type: Date, required: true },
    outAt: Date,
    closed: { type: Boolean, default: false },
    autoClosed: { type: Boolean, default: false },
    source: { type: String, enum: ['WEB', 'MOBILE', 'BIOMETRIC', 'CORRECTION', 'SYSTEM'], default: 'WEB' },
  },
  { _id: false }
);

const attendanceSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    workDate: { type: String, required: true },
    dateObj: { type: Date, required: true },
    shift: { type: Schema.Types.ObjectId, ref: 'Shift' },
    shiftSource: { type: String, enum: ['ROSTER', 'DEFAULT', 'NONE'], default: 'NONE' },
    rosterEntry: { type: Schema.Types.ObjectId, ref: 'RosterEntry' },
    scheduledStart: Date,
    scheduledEnd: Date,
    scheduledPaidMinutes: { type: Number, default: 0 },
    sessions: { type: [sessionSchema], default: [] },
    firstInAt: Date,
    lastOutAt: Date,
    workedMinutes: { type: Number, default: 0 },
    breakMinutes: { type: Number, default: 0 },
    lateMinutes: { type: Number, default: 0 },
    earlyMinutes: { type: Number, default: 0 },
    overtimeMinutes: { type: Number, default: 0 },
    overtimeApproved: { type: Boolean, default: false },
    isOffDayWorked: { type: Boolean, default: false },
    status: { type: String, enum: Object.values(ATT_STATUS), default: ATT_STATUS.NOT_STARTED },
    leaveApplication: { type: Schema.Types.ObjectId, ref: 'LeaveApplication' },
    holiday: { type: Schema.Types.ObjectId, ref: 'Holiday' },
    hasCorrection: { type: Boolean, default: false },
    originalValues: Schema.Types.Mixed,
    isLocked: { type: Boolean, default: false },
    computedAt: Date,
  },
  { timestamps: true }
);

attendanceSchema.index({ employee: 1, workDate: 1 }, { unique: true });
attendanceSchema.index({ department: 1, dateObj: -1 });
attendanceSchema.index({ workDate: 1, status: 1 });
attendanceSchema.index({ employee: 1, dateObj: -1 });
attendanceSchema.index({ shift: 1, workDate: 1 });

module.exports = model('Attendance', attendanceSchema);
