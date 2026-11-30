const { Department, Employee, Roster } = require('../models');
const { ConflictError, NotFoundError, BusinessRuleError } = require('../utils/errors');
const { audit } = require('./audit.service');
const { managedDepartmentIds } = require('./guards');
const { SCOPE } = require('../config/constants');

async function list(actor, { search, status, page = 1, limit = 20 }) {
  const filter = { isDeleted: false };
  if (status) filter.status = status;
  if (search) filter.$or = [{ name: new RegExp(search, 'i') }, { code: new RegExp(search, 'i') }];

  if (actor.scope !== SCOPE.GLOBAL) {
    const ids = await managedDepartmentIds(actor);
    if (actor.role === 'EMPLOYEE') {
      filter._id = actor.departmentId;
    } else {
      filter._id = { $in: ids || [] };
    }
  }

  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    Department.find(filter)
      .populate('head', 'firstName lastName')
      .populate('manager', 'firstName lastName')
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Department.countDocuments(filter),
  ]);

  const counts = await Employee.aggregate([
    { $match: { isDeleted: false, status: 'ACTIVE', department: { $in: rows.map((r) => r._id) } } },
    { $group: { _id: '$department', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));

  return {
    rows: rows.map((d) => ({
      id: d._id,
      name: d.name,
      code: d.code,
      description: d.description,
      head: d.head ? { id: d.head._id, name: `${d.head.firstName} ${d.head.lastName}` } : null,
      manager: d.manager ? { id: d.manager._id, name: `${d.manager.firstName} ${d.manager.lastName}` } : null,
      employeeCount: countMap[String(d._id)] || 0,
      status: d.status,
      createdAt: d.createdAt,
    })),
    total,
  };
}

async function getById(id) {
  const d = await Department.findOne({ _id: id, isDeleted: false })
    .populate('head', 'firstName lastName employeeCode')
    .populate('manager', 'firstName lastName employeeCode')
    .lean();
  if (!d) throw new NotFoundError('Department');
  const employeeCount = await Employee.countDocuments({ department: d._id, isDeleted: false, status: 'ACTIVE' });
  return { ...d, id: d._id, employeeCount };
}

async function create(actor, dto, ctx) {
  const exists = await Department.findOne({ $or: [{ code: dto.code }, { name: dto.name }], isDeleted: false });
  if (exists) throw new ConflictError('DUPLICATE_DEPARTMENT', 'A department with this name or code already exists');

  const doc = await Department.create({ ...dto });
  await audit('DEPARTMENT_CREATED', { entityType: 'DEPARTMENT', entityId: doc._id, after: doc }, ctx);
  return doc;
}

async function update(actor, id, dto, ctx) {
  const before = await Department.findOne({ _id: id, isDeleted: false });
  if (!before) throw new NotFoundError('Department');

  if (dto.code && dto.code !== before.code) {
    const used = await Roster.exists({ department: id });
    if (used) throw new ConflictError('DEPARTMENT_CODE_LOCKED', 'Code cannot change once rosters exist for this department');
  }

  Object.assign(before, dto);
  await before.save();
  await audit('DEPARTMENT_UPDATED', { entityType: 'DEPARTMENT', entityId: before._id, before, after: before }, ctx);
  return before;
}

async function setStatus(actor, id, status, ctx) {
  const dept = await Department.findOne({ _id: id, isDeleted: false });
  if (!dept) throw new NotFoundError('Department');

  if (status === 'INACTIVE') {
    const activeEmployees = await Employee.countDocuments({ department: id, status: 'ACTIVE', isDeleted: false });
    if (activeEmployees > 0) {
      throw new ConflictError(
        'DEPARTMENT_NOT_EMPTY',
        `Cannot deactivate: ${activeEmployees} active employee(s) still belong to this department`
      );
    }
  }
  dept.status = status;
  await dept.save();
  await audit(status === 'INACTIVE' ? 'DEPARTMENT_DEACTIVATED' : 'DEPARTMENT_UPDATED', {
    entityType: 'DEPARTMENT',
    entityId: dept._id,
    after: dept,
  }, ctx);
  return dept;
}

async function employees(actor, id, { page = 1, limit = 20 }) {
  if (actor.scope !== SCOPE.GLOBAL) {
    const ids = await managedDepartmentIds(actor);
    if (!ids.map(String).includes(String(id))) {
      throw new NotFoundError('Department');
    }
  }
  const skip = (page - 1) * limit;
  const filter = { department: id, isDeleted: false };
  const [rows, total] = await Promise.all([
    Employee.find(filter).sort({ employeeCode: 1 }).skip(skip).limit(limit).lean(),
    Employee.countDocuments(filter),
  ]);
  return { rows, total };
}

async function options() {
  const rows = await Department.find({ isDeleted: false, status: 'ACTIVE' }).select('name code').sort({ name: 1 }).lean();
  return rows.map((d) => ({ id: d._id, name: d.name, code: d.code }));
}

module.exports = { list, getById, create, update, setStatus, employees, options };

