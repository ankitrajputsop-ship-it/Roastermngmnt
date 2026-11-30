const { Schema, model } = require('mongoose');

const departmentSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9]{2,10}$/ },
    description: { type: String, maxlength: 500 },
    head: { type: Schema.Types.ObjectId, ref: 'Employee' },
    manager: { type: Schema.Types.ObjectId, ref: 'Employee' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true }
);

departmentSchema.index({ manager: 1 });
departmentSchema.index({ head: 1 });
departmentSchema.index({ status: 1, isDeleted: 1 });

module.exports = model('Department', departmentSchema);

