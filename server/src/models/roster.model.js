const { Schema, model } = require('mongoose');
const { ROSTER_STATUS } = require('../config/constants');

const rosterSchema = new Schema(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    weekStart: { type: String, required: true },
    weekStartDate: { type: Date, required: true },
    weekEnd: { type: String, required: true },
    weekEndDate: Date,
    isoWeek: { type: String },
    status: { type: String, enum: Object.values(ROSTER_STATUS), default: ROSTER_STATUS.DRAFT },
    version: { type: Number, default: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: Date,
    copiedFrom: { type: Schema.Types.ObjectId, ref: 'Roster' },
    generatedAt: Date,
    notes: { type: String, maxlength: 500 },
    stats: {
      assignedCells: { type: Number, default: 0 },
      offCells: { type: Number, default: 0 },
      holidayCells: { type: Number, default: 0 },
      errors: { type: Number, default: 0 },
      warnings: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

rosterSchema.index({ department: 1, weekStart: 1 }, { unique: true });
rosterSchema.index({ department: 1, weekStartDate: -1 });
rosterSchema.index({ status: 1, weekStartDate: -1 });

module.exports = model('Roster', rosterSchema);
