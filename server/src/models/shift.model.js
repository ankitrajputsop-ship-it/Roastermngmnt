const { Schema, model } = require('mongoose');

const shiftSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 5 },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    crossesMidnight: { type: Boolean, default: false },
    breakMinutes: { type: Number, default: 60, min: 0, max: 240 },
    graceMinutes: { type: Number, default: 10, min: 0, max: 120 },
    minStaffing: { type: Number, default: 1, min: 0, max: 500 },
    maxStaffing: { type: Number, default: 0, min: 0, max: 500 },
    colour: { type: String, default: '#4F46E5' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true }
);

shiftSchema.index({ status: 1, isDeleted: 1 });

module.exports = model('Shift', shiftSchema);

