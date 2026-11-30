const { Schema, model } = require('mongoose');
const { ROLES } = require('../config/constants');

const employeeSchema = new Schema(
  {
    employeeCode: { type: String, required: true, unique: true, match: /^EMP-\d{4,}$/ },
    firstName: { type: String, required: true, trim: true, maxlength: 60 },
    lastName: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    designation: { type: String, required: true, trim: true, maxlength: 100 },
    role: { type: String, enum: Object.values(ROLES), default: ROLES.EMPLOYEE },
    reportingManager: { type: Schema.Types.ObjectId, ref: 'Employee' },
    defaultShift: { type: Schema.Types.ObjectId, ref: 'Shift' },
    weeklyOffDays: { type: [Number], default: [0, 6] },
    joinDate: { type: Date, required: true },
    exitDate: Date,
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'ON_LEAVE_LONG'], default: 'ACTIVE' },
    address: {
      line1: String,
      line2: String,
      city: String,
      state: String,
      postalCode: String,
      country: String,
    },
    emergencyContact: { name: String, relation: String, phone: String },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

employeeSchema.virtual('fullName').get(function getFullName() {
  return `${this.firstName} ${this.lastName}`;
});

employeeSchema.index({ department: 1, status: 1 });
employeeSchema.index({ reportingManager: 1 });
employeeSchema.index({ role: 1 });
employeeSchema.index({ status: 1, isDeleted: 1 });

module.exports = model('Employee', employeeSchema);

