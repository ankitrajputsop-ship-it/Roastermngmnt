const { Schema, model } = require('mongoose');
const { ROSTER_ENTRY_TYPE } = require('../config/constants');

const rosterEntrySchema = new Schema(
  {
    roster: { type: Schema.Types.ObjectId, ref: 'Roster', required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    date: { type: String, required: true },
    dateObj: { type: Date, required: true },
    dayOfWeek: { type: Number },
    type: { type: String, enum: Object.values(ROSTER_ENTRY_TYPE), required: true },
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', default: null },
    startAt: Date,
    endAt: Date,
    paidMinutes: { type: Number, default: 0 },
    conflicts: [
      {
        code: String,
        message: String,
        severity: { type: String, enum: ['error', 'warning'] },
        date: String,
      },
    ],
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

rosterEntrySchema.index({ roster: 1, employee: 1, date: 1 }, { unique: true });
rosterEntrySchema.index({ employee: 1, date: 1 });
rosterEntrySchema.index({ department: 1, date: 1 });
rosterEntrySchema.index({ roster: 1, date: 1 });
rosterEntrySchema.index({ shift: 1, date: 1 });

module.exports = model('RosterEntry', rosterEntrySchema);
