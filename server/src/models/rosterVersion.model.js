const { Schema, model } = require('mongoose');

const rosterVersionSchema = new Schema(
  {
    roster: { type: Schema.Types.ObjectId, ref: 'Roster', required: true },
    version: { type: Number, required: true },
    snapshot: { type: [Schema.Types.Mixed], default: [] },
    diff: {
      added: { type: Number, default: 0 },
      removed: { type: Number, default: 0 },
      changed: { type: Number, default: 0 },
    },
    changedEmployees: [{ type: Schema.Types.ObjectId, ref: 'Employee' }],
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: { type: Date, default: Date.now },
    recipientCount: { type: Number, default: 0 },
    checksum: String,
  },
  { timestamps: true }
);

rosterVersionSchema.index({ roster: 1, version: 1 }, { unique: true });

module.exports = model('RosterVersion', rosterVersionSchema);
