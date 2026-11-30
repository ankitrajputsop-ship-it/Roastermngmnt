const { Holiday, Department } = require('../models');
const { NotFoundError, BusinessRuleError, ConflictError } = require('../utils/errors');
const { localToUtc } = require('../utils/time');
const { audit } = require('./audit.service');

function serialize(h) {
  return {
    id: h._id,
    name: h.name,
    date: h.date,
    year: h.year,
    type: h.type,
    isPaid: h.isPaid,
    department: h.department && h.department.name ? { id: h.department._id, name: h.department.name } : h.department || null,
  };
}

async function list({ year, departmentId } = {}) {
  const filter = { isDeleted: false };
  if (year) filter.year = Number(year);
  filter.$or = [{ department: null }, ...(departmentId ? [{ department: departmentId }] : [])];
  const rows = await Holiday.find(filter).populate('department', 'name code').sort({ date: 1 }).lean();
  return rows.map(serialize);
}

async function getById(id) {
  const h = await Holiday.findOne({ _id: id, isDeleted: false }).populate('department', 'name code').lean();
  if (!h) throw new NotFoundError('Holiday');
  return serialize(h);
}

async function create(actor, dto, ctx) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.date)) {
    throw new BusinessRuleError('INVALID_DATE', 'Date must be in YYYY-MM-DD format');
  }
  const exists = await Holiday.exists({
    date: dto.date,
    isDeleted: false,
    ...(dto.departmentId ? { department: dto.departmentId } : { department: null }),
  });
  if (exists) throw new ConflictError('DUPLICATE_HOLIDAY', 'A holiday already exists for this date');

  if (dto.departmentId) {
    const dept = await Department.findOne({ _id: dto.departmentId, isDeleted: false }).lean();
    if (!dept) throw new BusinessRuleError('INVALID_DEPARTMENT', 'Department not found');
  }

  const doc = await Holiday.create({
    name: dto.name,
    date: dto.date,
    dateObj: localToUtc(dto.date, '00:00'),
    year: Number(dto.date.slice(0, 4)),
    type: dto.type || 'PUBLIC',
    department: dto.departmentId || null,
    isPaid: dto.isPaid !== false,
  });
  await audit('HOLIDAY_CREATED', { entityType: 'HOLIDAY', entityId: doc._id, after: doc }, ctx);
  return getById(doc._id);
}

async function update(actor, id, dto, ctx) {
  const before = await Holiday.findOne({ _id: id, isDeleted: false });
  if (!before) throw new NotFoundError('Holiday');
  const snapshot = before.toObject();

  if (dto.date && dto.date !== before.date) {
    before.date = dto.date;
    before.dateObj = localToUtc(dto.date, '00:00');
    before.year = Number(dto.date.slice(0, 4));
  }
  ['name', 'type', 'isPaid'].forEach((k) => {
    if (dto[k] !== undefined) before[k] = dto[k];
  });
  await before.save();
  await audit('HOLIDAY_UPDATED', { entityType: 'HOLIDAY', entityId: before._id, before: snapshot, after: before }, ctx);
  return getById(before._id);
}

async function remove(actor, id, ctx) {
  const before = await Holiday.findOne({ _id: id, isDeleted: false });
  if (!before) throw new NotFoundError('Holiday');
  before.isDeleted = true;
  before.deletedAt = new Date();
  await before.save();
  await audit('HOLIDAY_DELETED', { entityType: 'HOLIDAY', entityId: before._id, before }, ctx);
  return { id };
}

/** Map of YYYY-MM-DD -> holiday for a date range (used by attendance + leave). */
async function holidayMap(fromDate, toDate, departmentId) {
  const filter = {
    isDeleted: false,
    date: { $gte: fromDate, $lte: toDate },
    $or: [{ department: null }, ...(departmentId ? [{ department: departmentId }] : [])],
  };
  const rows = await Holiday.find(filter).lean();
  const map = new Map();
  rows.forEach((h) => map.set(h.date, h));
  return map;
}

module.exports = { list, getById, create, update, remove, holidayMap };

