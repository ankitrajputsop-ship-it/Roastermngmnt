const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Employee, User, Department, LeaveType, LeaveBalance, Counter, RefreshToken } = require('../models');
const { ConflictError, NotFoundError, BusinessRuleError, ForbiddenError } = require('../utils/errors');
const { audit } = require('./audit.service');
const { managedDepartmentIds, scopeFilter, assertDepartmentScope } = require('./guards');
const { withTransaction, opt } = require('../utils/tx');
const { SCOPE, ROLES } = require('../config/constants');
const { todayStr } = require('../utils/time');
const { revokeSession } = require('../config/socket');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tempPassword() {
  return `Wms@${crypto.randomInt(100000, 999999)}`;
}

/** MR-08 / EC-15: walk the manager chain to prevent cycles. */
async function assertNoReportingCycle(employeeId, managerId) {
  let cursor = managerId;
  let depth = 0;
  while (cursor) {
    if (String(cursor) === String(employeeId)) {
      throw new BusinessRuleError('CIRCULAR_REPORTING', 'This reporting manager would create a loop');
    }
    depth += 1;
    if (depth > 20) throw new BusinessRuleError('REPORTING_CHAIN_TOO_DEEP', 'Reporting chain is too deep');
    // eslint-disable-next-line no-await-in-loop
    const next = await Employee.findById(cursor).select('reportingManager').lean();
    cursor = next?.reportingManager;
  }
}

async function list(actor, q) {
  const page = q.page || 1;
  const limit = Math.min(q.limit || 20, 100);
  const filter = { isDeleted: false };

  if (q.departmentId) filter.department = q.departmentId;
  if (q.role) filter.role = q.role;
  if (q.status) filter.status = q.status;
  if (q.search) {
    const rx = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { employeeCode: rx }];
  }

  // Layer 5: actor scope always wins.
  if (actor.scope === SCOPE.SELF) {
    filter._id = actor.employeeId;
  } else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: (ids || []).filter(Boolean) };
  }

  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    Employee.find(filter)
      .populate('department', 'name code')
      .populate('reportingManager', 'firstName lastName employeeCode')
      .sort({ employeeCode: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Employee.countDocuments(filter),
  ]);

  return {
    rows: rows.map(serialize),
    total,
    page,
    limit,
  };
}

function serialize(e) {
  return {
    id: e._id,
    employeeCode: e.employeeCode,
    firstName: e.firstName,
    lastName: e.lastName,
    name: `${e.firstName} ${e.lastName}`,
    email: e.email,
    phone: e.phone,
    designation: e.designation,
    role: e.role,
    status: e.status,
    joinDate: e.joinDate,
    weeklyOffDays: e.weeklyOffDays,
    department: e.department && e.department.name
      ? { id: e.department._id, name: e.department.name, code: e.department.code }
      : e.department,
    reportingManager: e.reportingManager && e.reportingManager.firstName
      ? {
          id: e.reportingManager._id,
          name: `${e.reportingManager.firstName} ${e.reportingManager.lastName}`,
        }
      : e.reportingManager || null,
    address: e.address,
    emergencyContact: e.emergencyContact,
  };
}

async function getById(actor, id) {
  if (actor.scope !== SCOPE.GLOBAL) {
    if (actor.scope === SCOPE.SELF) {
      if (String(actor.employeeId) !== String(id)) throw new ForbiddenError('OUT_OF_SCOPE');
    } else {
      await assertDepartmentScope(actor, id);
    }
  }
  const e = await Employee.findOne({ _id: id, isDeleted: false })
    .populate('department', 'name code')
    .populate('reportingManager', 'firstName lastName employeeCode designation')
    .lean();
  if (!e) throw new NotFoundError('Employee');
  return serialize(e);
}

async function create(actor, dto, ctx) {
  const dept = await Department.findOne({ _id: dto.departmentId, status: 'ACTIVE', isDeleted: false }).lean();
  if (!dept) throw new BusinessRuleError('INVALID_DEPARTMENT', 'Please choose an active department');

  if (await Employee.exists({ email: dto.email })) {
    throw new ConflictError('DUPLICATE_EMAIL', 'An employee with this email already exists');
  }

  let manager = null;
  if (dto.reportingManagerId) {
    manager = await Employee.findOne({ _id: dto.reportingManagerId, status: 'ACTIVE', isDeleted: false }).lean();
    if (!manager) throw new BusinessRuleError('INVALID_MANAGER', 'Reporting manager not found or inactive');
    if (manager.role === ROLES.EMPLOYEE) {
      throw new BusinessRuleError('REPORTING_MANAGER_ROLE', 'The reporting manager must have the MANAGER or ADMIN role');
    }
  }

  const password = dto.password || tempPassword();
  const passwordHash = await bcrypt.hash(password, 12);

  const result = await withTransaction(async (session) => {
    const seq = await Counter.next('employeeCode');
    const employeeCode = `EMP-${String(seq).padStart(4, '0')}`;

    const [employee] = await Employee.create(
      [
        {
          employeeCode,
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          phone: dto.phone,
          department: dto.departmentId,
          designation: dto.designation,
          role: dto.role || ROLES.EMPLOYEE,
          reportingManager: dto.reportingManagerId,
          defaultShift: dto.defaultShiftId,
          weeklyOffDays: dto.weeklyOffDays || [0, 6],
          joinDate: dto.joinDate ? new Date(dto.joinDate) : new Date(),
          status: 'ACTIVE',
        },
      ],
      opt(session)
    );

    const [user] = await User.create(
      [
        {
          email: dto.email.toLowerCase(),
          passwordHash,
          role: employee.role,
          employee: employee._id,
          department: employee.department,
          isActive: true,
          mustChangePassword: true,
        },
      ],
      opt(session)
    );

    const types = await LeaveType.find({ status: 'ACTIVE', isDeleted: false, balanceTracked: true }).lean();
    const year = new Date().getFullYear();
    if (types.length) {
      await LeaveBalance.insertMany(
        types.map((t) => ({
          employee: employee._id,
          leaveType: t._id,
          year,
          allocated: t.annualAllocation,
          carriedForward: 0,
          used: 0,
          pending: 0,
        })),
        opt(session)
      );
    }

    await audit('EMPLOYEE_CREATED', { entityType: 'EMPLOYEE', entityId: employee._id, after: employee }, ctx);
    return { employee, user };
  });

  return {
    employee: serialize(await Employee.findById(result.employee._id).populate('department', 'name code').lean()),
    credentials: {
      email: dto.email,
      temporaryPassword: password,
      mustChangePassword: true,
    },
  };
}

async function update(actor, id, dto, ctx) {
  const before = await Employee.findOne({ _id: id, isDeleted: false });
  if (!before) throw new NotFoundError('Employee');
  const snapshot = before.toObject();

  if (dto.departmentId && String(dto.departmentId) !== String(before.department)) {
    const dept = await Department.findOne({ _id: dto.departmentId, status: 'ACTIVE', isDeleted: false }).lean();
    if (!dept) throw new BusinessRuleError('INVALID_DEPARTMENT', 'Please choose an active department');
    before.department = dto.departmentId;
    await User.updateOne({ employee: before._id }, { department: dto.departmentId });
  }

  if (dto.reportingManagerId !== undefined) {
    if (dto.reportingManagerId) {
      if (String(dto.reportingManagerId) === String(id)) {
        throw new BusinessRuleError('CIRCULAR_REPORTING', 'An employee cannot report to themselves');
      }
      const mgr = await Employee.findOne({ _id: dto.reportingManagerId, status: 'ACTIVE', isDeleted: false }).lean();
      if (!mgr) throw new BusinessRuleError('INVALID_MANAGER', 'Reporting manager not found or inactive');
      if (mgr.role === ROLES.EMPLOYEE) {
        throw new BusinessRuleError('REPORTING_MANAGER_ROLE', 'The reporting manager must have the MANAGER or ADMIN role');
      }
      await assertNoReportingCycle(id, dto.reportingManagerId);
    }
    before.reportingManager = dto.reportingManagerId || undefined;
  }

  ['firstName', 'lastName', 'phone', 'designation', 'weeklyOffDays', 'defaultShiftId'].forEach((k) => {
    if (dto[k] !== undefined) {
      if (k === 'defaultShiftId') before.defaultShift = dto[k];
      else before[k] = dto[k];
    }
  });

  if (dto.role && dto.role !== before.role) {
    before.role = dto.role;
    const user = await User.findOne({ employee: before._id });
    if (user) {
      user.role = dto.role;
      user.tokenVersion += 1;
      await user.save();
      await RefreshToken.updateMany(
        { user: user._id, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'ROLE_CHANGED' } }
      );
      revokeSession(String(user._id));
    }
    await audit('USER_ROLE_CHANGED', {
      entityType: 'EMPLOYEE',
      entityId: before._id,
      before: { role: snapshot.role },
      after: { role: dto.role },
    }, ctx);
  }

  await before.save();
  await audit('EMPLOYEE_UPDATED', { entityType: 'EMPLOYEE', entityId: before._id, before: snapshot, after: before }, ctx);
  return serialize(await Employee.findById(before._id).populate('department', 'name code').lean());
}

async function setStatus(actor, id, status, ctx) {
  if (String(id) === String(actor.employeeId)) {
    throw new BusinessRuleError('CANNOT_DEACTIVATE_SELF', 'You cannot change your own account status');
  }
  const employee = await Employee.findOne({ _id: id, isDeleted: false });
  if (!employee) throw new NotFoundError('Employee');

  if (status === 'INACTIVE') {
    const admins = await User.countDocuments({ role: ROLES.ADMIN, isActive: true });
    const user = await User.findOne({ employee: id }).lean();
    if (user?.role === ROLES.ADMIN && admins <= 1) {
      throw new BusinessRuleError('LAST_ADMIN', 'At least one active administrator must remain');
    }
  }

  employee.status = status;
  employee.exitDate = status === 'INACTIVE' ? new Date() : undefined;
  await employee.save();

  const user = await User.findOne({ employee: id });
  if (user) {
    user.isActive = status === 'ACTIVE';
    user.tokenVersion += 1;
    await user.save();
    if (status === 'INACTIVE') {
      await RefreshToken.updateMany(
        { user: user._id, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'DEACTIVATED' } }
      );
      revokeSession(String(user._id));
      await audit('ACCOUNT_DEACTIVATED', { entityType: 'EMPLOYEE', entityId: employee._id }, ctx);
    } else {
      await audit('ACCOUNT_REACTIVATED', { entityType: 'EMPLOYEE', entityId: employee._id }, ctx);
    }
  }
  await audit('EMPLOYEE_UPDATED', { entityType: 'EMPLOYEE', entityId: employee._id, after: employee }, ctx);
  return { id: employee._id, status: employee.status };
}

/** Self-service: only contact fields are accepted (EMP-10). */
async function updateSelf(actor, dto, ctx) {
  const employee = await Employee.findOne({ _id: actor.employeeId, isDeleted: false });
  if (!employee) throw new NotFoundError('Employee');
  const before = employee.toObject();
  if (dto.phone !== undefined) employee.phone = dto.phone;
  if (dto.address !== undefined) employee.address = dto.address;
  if (dto.emergencyContact !== undefined) employee.emergencyContact = dto.emergencyContact;
  await employee.save();
  await audit('EMPLOYEE_UPDATED', { entityType: 'EMPLOYEE', entityId: employee._id, before, after: employee, reason: 'self_service' }, ctx);
  return serialize(await Employee.findById(employee._id).populate('department', 'name code').lean());
}

async function resetPassword(actor, id, ctx) {
  const employee = await Employee.findOne({ _id: id, isDeleted: false }).lean();
  if (!employee) throw new NotFoundError('Employee');
  const user = await User.findOne({ employee: id });
  if (!user) throw new NotFoundError('User account');
  const password = tempPassword();
  user.passwordHash = await bcrypt.hash(password, 12);
  user.mustChangePassword = true;
  user.tokenVersion += 1;
  await user.save();
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'PASSWORD_CHANGED' } }
  );
  await audit('USER_PASSWORD_RESET', { entityType: 'EMPLOYEE', entityId: employee._id }, ctx);
  return { email: employee.email, temporaryPassword: password };
}

async function options(actor, { departmentId, role }) {
  const filter = { status: 'ACTIVE', isDeleted: false };
  if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids || [] };
  }
  if (departmentId) filter.department = departmentId;
  if (role) filter.role = role;
  const rows = await Employee.find(filter).select('employeeCode firstName lastName designation department role').sort({ employeeCode: 1 }).lean();
  return rows.map((e) => ({
    id: e._id,
    name: `${e.firstName} ${e.lastName}`,
    employeeCode: e.employeeCode,
    designation: e.designation,
    role: e.role,
    department: e.department,
  }));
}

async function attendanceSummary(actor, id, month) {
  if (actor.scope === SCOPE.SELF && String(actor.employeeId) !== String(id)) {
    throw new ForbiddenError('OUT_OF_SCOPE');
  }
  if (actor.scope !== SCOPE.GLOBAL && actor.scope !== SCOPE.SELF) {
    await assertDepartmentScope(actor, id);
  }
  const { Attendance } = require('../models');
  const prefix = month || todayStr().slice(0, 7);
  const rows = await Attendance.find({ employee: id, workDate: new RegExp(`^${prefix}`) }).lean();
  const totals = {
    present: 0,
    late: 0,
    absent: 0,
    halfDay: 0,
    leave: 0,
    weeklyOff: 0,
    holiday: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
  };
  rows.forEach((r) => {
    if (r.status === 'PRESENT') totals.present += 1;
    if (r.status === 'LATE') { totals.late += 1; totals.present += 1; }
    if (r.status === 'ABSENT') totals.absent += 1;
    if (r.status === 'HALF_DAY') totals.halfDay += 1;
    if (r.status === 'LEAVE') totals.leave += 1;
    if (r.status === 'WEEKLY_OFF') totals.weeklyOff += 1;
    if (r.status === 'HOLIDAY') totals.holiday += 1;
    totals.workedMinutes += r.workedMinutes || 0;
    totals.overtimeMinutes += r.overtimeMinutes || 0;
  });
  return { month: prefix, employeeId: id, totals, days: rows.sort((a, b) => b.workDate.localeCompare(a.workDate)) };
}

module.exports = {
  list,
  getById,
  create,
  update,
  setStatus,
  updateSelf,
  resetPassword,
  options,
  attendanceSummary,
  serialize,
};

