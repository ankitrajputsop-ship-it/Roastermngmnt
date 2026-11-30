const { Schema, model } = require('mongoose');

const holidaySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    date: { type: String, required: true },
    dateObj: { type: Date, required: true },
    year: { type: Number },
    type: { type: String, enum: ['PUBLIC', 'RESTRICTED', 'OPTIONAL'], default: 'PUBLIC' },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    isPaid: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true }
);

holidaySchema.index({ dateObj: 1 });
holidaySchema.index({ year: 1, department: 1 });

module.exports = model('Holiday', holidaySchema);

