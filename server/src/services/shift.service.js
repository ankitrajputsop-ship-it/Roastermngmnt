const { Shift, RosterEntry, Roster } = require('../models');
const { ConflictError, NotFoundError, BusinessRuleError } = require('../utils/errors');
const { shiftMinutes, resolveShiftInstance, todayStr } = require('../utils/time');
const { audit } = require('./audit.service');

function decorate(shift) {
  const { gross, paid } = shiftMinutes(shift);
  return {
    id: shift._id,
    name: shift.name,
    code: shift.code,
    startTime: shift.startTime,
    endTime: shift.endTime,
    crossesMidnight: gross > 1440 - 1 ? true : shift.endTime <= shift.startTime,
    breakMinutes: shift.breakMinutes,
    graceMinutes: shift.graceMinutes,
    minStaffing: shift.minStaffing,
    maxStaffing: shift.maxStaffing,
    colour: shift.colour,
    status: shift.status,
    grossMinutes: gross,
    paidMinutes: paid,
  };
}

async function list({ status, search } = {}) {
  const filter = { isDeleted: false };
  if (status) filter.status = status;
  if (search) {
    filter.$or = [{ name: new RegExp(search, 'i') }, { code: new RegExp(search, 'i') }];
  }
  const rows = await Shift.find(filter).sort({ code: 1 }).lean();
  return rows.map(decorate);
}

async function getById(id) {
  const s = await Shift.findOne({ _id: id, isDeleted: false }).lean();
  if (!s) throw new NotFoundError('Shift');
  return decorate(s);
}

function validateShape(dto) {
  if (dto.endTime === dto.startTime) {
    throw new BusinessRuleError('INVALID_SHIFT_TIME', 'Start and end time cannot be identical');
  }
  if (dto.maxStaffing && dto.minStaffing > dto.maxStaffing) {
    throw new BusinessRuleError('INVALID_STAFFING', 'Minimum staffing cannot exceed maximum staffing');
  }
}

async function create(actor, dto, ctx) {
  validateShape(dto);
  const doc = await Shift.create({
    ...dto,
    crossesMidnight: dto.endTime <= dto.startTime,
  });
  await audit('SHIFT_CREATED', { entityType: 'SHIFT', entityId: doc._id, after: doc }, ctx);
  return decorate(doc.toObject());
}

async function update(actor, id, dto, ctx) {
  const before = await Shift.findOne({ _id: id, isDeleted: false });
  if (!before) throw new NotFoundError('Shift');
  const snapshot = before.toObject();
  const merged = { ...snapshot, ...dto };
  validateShape(merged);

  Object.assign(before, dto);
  before.crossesMidnight = before.endTime <= before.startTime;
  await before.save();

  // SFT-07: historical attendance/roster snapshots are untouched by design.
  await audit('SHIFT_UPDATED', { entityType: 'SHIFT', entityId: before._id, before: snapshot, after: before }, ctx);
  return decorate(before.toObject());
}

async function setStatus(actor, id, status, ctx) {
  const shift = await Shift.findOne({ _id: id, isDeleted: false });
  if (!shift) throw new NotFoundError('Shift');

  if (status === 'INACTIVE') {
    const today = todayStr();
    const openRoster = await Roster.findOne({
      status: { $in: ['DRAFT', 'PUBLISHED'] },
      weekEnd: { $gte: today },
    }).select('_id').lean();
    if (openRoster) {
      const used = await RosterEntry.exists({ roster: openRoster._id, shift: id });
      if (used) throw new ConflictError('SHIFT_IN_USE', 'This shift is used in a current or upcoming roster');
    }
  }
  shift.status = status;
  await shift.save();
  await audit(status === 'INACTIVE' ? 'SHIFT_DEACTIVATED' : 'SHIFT_UPDATED', {
    entityType: 'SHIFT',
    entityId: shift._id,
    after: shift,
  }, ctx);
  return decorate(shift.toObject());
}

/** Today's shift for the caller, resolved from the published roster, else the default shift. */
async function todayFor(employee, workDate = todayStr()) {
  const entry = await RosterEntry.findOne({ employee: employee._id, date: workDate })
    .populate({ path: 'roster', match: { status: 'PUBLISHED' } })
    .lean();

  if (entry && entry.roster) {
    if (entry.type === 'OFF') return { workDate, type: 'OFF', shift: null, shiftSource: 'ROSTER' };
    if (entry.type === 'HOLIDAY') return { workDate, type: 'HOLIDAY', shift: null, shiftSource: 'ROSTER' };
    const shift = await Shift.findById(entry.shift).lean();
    if (shift) {
      const inst = resolveShiftInstance(shift, workDate);
      return {
        workDate,
        type: 'SHIFT',
        shiftSource: 'ROSTER',
        shift: { ...decorate(shift), startAt: inst.startAt, endAt: inst.endAt },
      };
    }
  }

  if (employee.defaultShift) {
    const shift = await Shift.findById(employee.defaultShift).lean();
    if (shift && shift.status === 'ACTIVE') {
      const inst = resolveShiftInstance(shift, workDate);
      return {
        workDate,
        type: 'SHIFT',
        shiftSource: 'DEFAULT',
        shift: { ...decorate(shift), startAt: inst.startAt, endAt: inst.endAt },
      };
    }
  }
  return { workDate, type: 'NONE', shiftSource: 'NONE', shift: null };
}

module.exports = { list, getById, create, update, setStatus, decorate, todayFor };

