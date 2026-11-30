const { Schema, model } = require('mongoose');

/**
 * Append-only raw punch log (ADR-05). There is no update/delete path for this collection.
 */
const attendancePunchSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    attendance: { type: Schema.Types.ObjectId, ref: 'Attendance', required: true },
    workDate: { type: String, required: true },
    type: { type: String, enum: ['IN', 'OUT'], required: true },
    at: { type: Date, required: true },
    source: { type: String, enum: ['WEB', 'MOBILE', 'BIOMETRIC', 'CORRECTION', 'SYSTEM'], default: 'WEB' },
    sessionIndex: { type: Number, default: 0 },
    ip: String,
    userAgent: String,
    correctionRequest: { type: Schema.Types.ObjectId, ref: 'AttendanceCorrection' },
    reason: String,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

attendancePunchSchema.index({ employee: 1, at: 1 });
attendancePunchSchema.index({ attendance: 1, at: 1 });
attendancePunchSchema.index({ workDate: 1 });

module.exports = model('AttendancePunch', attendancePunchSchema);
