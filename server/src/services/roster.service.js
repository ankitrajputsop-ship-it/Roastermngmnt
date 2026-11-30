const crypto = require('crypto');
const {
  Roster,
  RosterEntry,
  RosterVersion,
  Employee,
  Shift,
  Department,
  LeaveApplication,
} = require('../models');
const { ConflictError, NotFoundError, BusinessRuleError, ForbiddenError } = require('../utils/errors');
const {
  addDays,
  dayOfWeek,
  mondayOf,
  isoWeekLabel,
  resolveShiftInstance,
  shiftMinutes,
  localToUtc,
  DOW_LABELS,
  todayStr,
} = require('../utils/time');
const { validateRoster } = require('./roster.validator');
const { holidayMap } = require('./holiday.service');
const { getSettings } = require('./settings.service');
const { notifyMany, recipientsForEmployees } = require('./notification.service');
const { managedDepartmentIds } = require('./guards');
const { audit } = require('./audit.service');
const { SCOPE } = require('../config/constants');

function serializeRoster(r) {
  const dept = r.department && r.department.name ? r.department : null;
  return {
    id: r._id,
    department: dept ? { id: dept._id, name: dept.name, code: dept.code } : r.department,
    weekStart: r.weekStart,
    weekEnd: r.weekEnd,
    isoWeek: r.isoWeek,
    status: r.status,
    version: r.version,
    stats: r.stats,
    notes: r.notes,
    publishedAt: r.publishedAt,
    generatedAt: r.generatedAt,
  };
}

function weekDates(weekStart) {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

async function ensureRoster(departmentId, weekStart, actor) {
  const start = mondayOf(weekStart);
  const dept = await Department.findOne({ _id: departmentId, isDeleted: false }).lean();
  if (!dept) throw new BusinessRuleError('INVALID_DEPARTMENT', 'Department not found');

  let roster = await Roster.findOne({ department: departmentId, weekStart: start });
  if (roster) return roster;

  roster = await Roster.create({
    department: departmentId,
    weekStart: start,
    weekStartDate: localToUtc(start, '00:00'),
    weekEnd: addDays(start, 6),
    weekEndDate: localToUtc(addDays(start, 6), '00:00'),
    isoWeek: isoWeekLabel(start),
    status: 'DRAFT',
    version: 1,
    createdBy: actor.userId,
  });
  return roster;
}

/** Managers get read-only visibility of their own departments (MR-22). */
async function assertCanRead(actor, roster) {
  if (actor.scope === SCOPE.GLOBAL) return true;
  if (actor.scope === SCOPE.SELF) throw new ForbiddenError('OUT_OF_SCOPE');
  const ids = await managedDepartmentIds(actor);
  if (!ids.some((id) => String(id) === String(roster.department))) {
    throw new ForbiddenError('OUT_OF_SCOPE', 'This roster is outside your departments');
  }
  return true;
}

async function list(actor, { departmentId, weekStart, status, limit = 50 } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (weekStart) filter.weekStart = mondayOf(weekStart);

  if (actor.scope === SCOPE.SELF) {
    const entries = await RosterEntry.find({ employee: actor.employeeId, ...(weekStart ? { date: { $gte: mondayOf(weekStart), $lte: addDays(mondayOf(weekStart), 6) } } : {}) })
      .select('roster')
      .lean();
    filter._id = { $in: [...new Set(entries.map((e) => String(e.roster)))] };
  } else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids };
  } else if (departmentId) {
    filter.department = departmentId;
  }

  const rows = await Roster.find(filter)
    .populate('department', 'name code')
    .sort({ weekStart: -1 })
    .limit(Math.min(limit, 200))
    .lean();
  return rows.map(serializeRoster);
}

async function getById(actor, id) {
  const roster = await Roster.findById(id).populate('department', 'name code').lean();
  if (!roster) throw new NotFoundError('Roster');
  await assertCanRead(actor, roster);
  return serializeRoster(roster);
}

async function contextFor(roster, entries) {
  const [employees, shifts, settings, holidays] = await Promise.all([
    Employee.find({ department: roster.department, isDeleted: false })
      .select('employeeCode firstName lastName designation status role weeklyOffDays')
      .sort({ employeeCode: 1 })
      .lean(),
    Shift.find({ isDeleted: false }).lean(),
    getSettings(),
    holidayMap(roster.weekStart, roster.weekEnd, roster.department),
  ]);

  const dates = weekDates(roster.weekStart);
  const leaves = new Set();
  const apps = await LeaveApplication.find({
    department: roster.department,
    status: 'APPROVED',
    fromDate: { $lte: roster.weekEnd },
    toDate: { $gte: roster.weekStart },
  })
    .select('employee fromDate toDate')
    .lean();
  apps.forEach((a) => {
    for (const d of dates) {
      if (d >= a.fromDate && d <= a.toDate) leaves.add(`${String(a.employee)}|${d}`);
    }
  });

  return {
    employees,
    shiftMap: new Map(shifts.map((s) => [String(s._id), s])),
    shifts,
    settings,
    holidays,
    leaves,
    dates,
    byCell: entries,
  };
}

async function matrix(actor, id) {
  const roster = await Roster.findById(id).populate('department', 'name code').lean();
  if (!roster) throw new NotFoundError('Roster');
  await assertCanRead(actor, roster);

  const entries = await RosterEntry.find({ roster: id }).lean();
  const ctx = await contextFor(roster, entries);
  const result = validateRoster({ ...ctx, entries });

  const cellMap = new Map();
  entries.forEach((e) => cellMap.set(`${String(e.employee)}|${e.date}`, e));

  return {
    roster: serializeRoster(roster),
    days: ctx.dates.map((date) => {
      const holiday = ctx.holidays.get(date);
      return {
        date,
        dayOfWeek: dayOfWeek(date),
        label: DOW_LABELS[dayOfWeek(date)],
        isWeekend: [0, 6].includes(dayOfWeek(date)),
        isHoliday: Boolean(holiday),
        holidayName: holiday ? holiday.name : null,
      };
    }),
    shifts: ctx.shifts.map((s) => {
      const { gross, paid } = shiftMinutes(s);
      return { id: s._id, code: s.code, name: s.name, startTime: s.startTime, endTime: s.endTime, colour: s.colour, grossMinutes: gross, paidMinutes: paid, crossesMidnight: s.endTime <= s.startTime, status: s.status };
    }),
    employees: ctx.employees.map((emp) => {
      const cells = {};
      ctx.dates.forEach((date) => {
        const entry = cellMap.get(`${String(emp._id)}|${date}`);
        cells[date] = entry
          ? {
              entryId: entry._id,
              type: entry.type,
              shiftId: entry.shift || null,
              conflicts: result.byCell.get(`${String(emp._id)}|${date}`) || entry.conflicts || [],
            }
          : {
              type: null,
              shiftId: null,
              conflicts: result.byCell.get(`${String(emp._id)}|${date}`) || [],
            };
      });
      return {
        id: emp._id,
        employeeCode: emp.employeeCode,
        name: `${emp.firstName} ${emp.lastName}`,
        designation: emp.designation,
        role: emp.role,
        status: emp.status,
        cells,
      };
    }),
    summary: {
      errors: result.errors.length,
      warnings: result.warnings.length,
      issues: result.issues.slice(0, 200),
    },
  };
}

async function recompute(roster, ctx) {
  const entries = await RosterEntry.find({ roster: roster._id }).lean();
  const merged = { ...ctx, entries };
  const result = validateRoster(merged);

  await RosterEntry.bulkWrite(
    entries.map((e) => ({
      updateOne: {
        filter: { _id: e._id },
        update: { $set: { conflicts: result.byCell.get(`${String(e.employee)}|${e.date}`) || [] } },
      },
    })),
    { ordered: false }
  );

  const stats = {
    assignedCells: entries.filter((e) => e.type === 'SHIFT').length,
    offCells: entries.filter((e) => e.type === 'OFF').length,
    holidayCells: entries.filter((e) => e.type === 'HOLIDAY').length,
    errors: result.errors.length,
    warnings: result.warnings.length,
  };
  roster.stats = stats;
  roster.generatedAt = new Date();
  await roster.save();
  return { result, entries, stats };
}

/**
 * Cell-level edit with optimistic concurrency (ADR-14).
 * A stale version returns 409 so the UI can reload rather than silently overwrite.
 */
async function upsertCells(actor, id, { version, cells }, ctxIn) {
  const roster = await Roster.findById(id);
  if (!roster) throw new NotFoundError('Roster');
  await assertCanRead(actor, roster);
  if (roster.status !== 'DRAFT') {
    throw new BusinessRuleError('ROSTER_NOT_EDITABLE', 'Only draft rosters can be edited');
  }
  if (Number(version) !== roster.version) {
    throw new ConflictError('STALE_ROSTER', 'This roster changed since you loaded it. Refresh and try again.');
  }

  const days = weekDates(roster.weekStart);
  const shifts = new Map((await Shift.find({ isDeleted: false }).lean()).map((s) => [String(s._id), s]));

  const ops = [];
  for (const cell of cells) {
    if (!days.includes(cell.date)) {
      throw new BusinessRuleError('DATE_OUT_OF_WEEK', `${cell.date} is outside this roster week`);
    }
    const employee = await Employee.findOne({ _id: cell.employeeId, department: roster.department, isDeleted: false }).lean();
    if (!employee) throw new BusinessRuleError('INVALID_EMPLOYEE', 'Employee does not belong to this department');

    let shift = null;
    let startAt = null;
    let endAt = null;
    let paidMinutes = 0;

    if (cell.type === 'SHIFT') {
      shift = shifts.get(String(cell.shiftId));
      if (!shift) throw new BusinessRuleError('INVALID_SHIFT', 'Choose a valid shift');
      const inst = resolveShiftInstance(shift, cell.date);
      startAt = inst.startAt;
      endAt = inst.endAt;
      paidMinutes = shiftMinutes(shift).paid;
    }

    ops.push({
      updateOne: {
        filter: { roster: roster._id, employee: cell.employeeId, date: cell.date },
        update: {
          $set: {
            type: cell.type,
            shift: shift ? shift._id : null,
            startAt,
            endAt,
            paidMinutes,
            dayOfWeek: dayOfWeek(cell.date),
            dateObj: localToUtc(cell.date, '00:00'),
            department: roster.department,
            updatedBy: actor.userId,
          },
          $setOnInsert: { conflicts: [] },
        },
        upsert: true,
      },
    });
  }

  if (ops.length) await RosterEntry.bulkWrite(ops, { ordered: false });

  roster.version += 1;
  await roster.save();

  const ctx = await (async () => {
    const entries = await RosterEntry.find({ roster: roster._id }).lean();
    const c = await contextFor(roster, entries);
    return c;
  })();
  const { stats, result } = await recompute(roster, ctx);

  await audit('ROSTER_CELLS_UPDATED', {
    entityType: 'ROSTER',
    entityId: roster._id,
    after: { cells: cells.length, version: roster.version },
  }, ctxIn);

  return { roster: serializeRoster(roster), stats, errors: result.errors.length, warnings: result.warnings.length };
}

/** Auto-generate a draft. Modes: SAME_SHIFT | ROTATION | COPY_PREVIOUS. */
async function generate(actor, dto, ctxIn) {
  const roster = await ensureRoster(dto.departmentId, dto.weekStart, actor);
  if (roster.status === 'PUBLISHED') {
    throw new BusinessRuleError('ROSTER_PUBLISHED', 'This week is already published. Archive it first to regenerate.');
  }

  const employees = await Employee.find({ department: roster.department, status: 'ACTIVE', isDeleted: false })
    .sort({ employeeCode: 1 })
    .lean();
  if (!employees.length) throw new BusinessRuleError('NO_EMPLOYEES', 'This department has no active employees');

  const shifts = await Shift.find({ status: 'ACTIVE', isDeleted: false }).sort({ code: 1 }).lean();
  if (!shifts.length) throw new BusinessRuleError('NO_SHIFTS', 'Create an active shift before generating a roster');

  const dates = weekDates(roster.weekStart);
  const holidays = await holidayMap(roster.weekStart, roster.weekEnd, roster.department);
  const mode = dto.mode || 'ROTATION';

  let previous = null;
  if (mode === 'COPY_PREVIOUS') {
    previous = await Roster.findOne({ department: roster.department, weekStart: addDays(roster.weekStart, -7) })
      .populate('_id')
      .lean();
    if (!previous) throw new BusinessRuleError('NO_PREVIOUS_WEEK', 'There is no roster for the previous week to copy');
  }

  const prevEntries = previous
    ? await RosterEntry.find({ roster: previous._id }).lean()
    : [];
  const prevMap = new Map(prevEntries.map((e) => [`${String(e.employee)}|${dayOfWeek(e.date)}`, e]));

  // Rotation assigns one shift per employee for the whole week (rest is always at
  // least 16h) and moves the block along every week, so nobody stays on nights.
  const weekOffset = Math.floor(new Date(`${roster.weekStart}T00:00:00Z`).getTime() / 604800000);

  const ops = [];
  employees.forEach((emp, empIndex) => {
    dates.forEach((date, dayIndex) => {
      const dow = dayOfWeek(date);
      let type = 'SHIFT';
      let shift = null;

      if (holidays.has(date)) {
        type = 'HOLIDAY';
      } else if ((emp.weeklyOffDays || [0, 6]).includes(dow)) {
        type = 'OFF';
      }

      if (type === 'SHIFT') {
        if (mode === 'SAME_SHIFT') {
          shift = shifts.find((s) => String(s._id) === String(dto.shiftId))
            || (emp.defaultShift && shifts.find((s) => String(s._id) === String(emp.defaultShift)))
            || shifts[0];
        } else if (mode === 'COPY_PREVIOUS') {
          const prev = prevMap.get(`${String(emp._id)}|${dow}`);
          shift = prev && prev.shift ? shifts.find((s) => String(s._id) === String(prev.shift)) : null;
          if (!shift) shift = shifts[empIndex % shifts.length];
        } else {
          shift = shifts[(empIndex + weekOffset) % shifts.length];
        }
      }

      const inst = shift ? resolveShiftInstance(shift, date) : { startAt: null, endAt: null };
      ops.push({
        updateOne: {
          filter: { roster: roster._id, employee: emp._id, date },
          update: {
            $set: {
              type,
              shift: shift ? shift._id : null,
              startAt: inst.startAt,
              endAt: inst.endAt,
              paidMinutes: shift ? shiftMinutes(shift).paid : 0,
              dayOfWeek: dow,
              dateObj: localToUtc(date, '00:00'),
              department: roster.department,
              updatedBy: actor.userId,
            },
            $setOnInsert: { conflicts: [] },
          },
          upsert: true,
        },
      });
    });
  });

  await RosterEntry.deleteMany({ roster: roster._id });
  await RosterEntry.insertMany(
    ops.map((o) => ({
      roster: roster._id,
      department: roster.department,
      employee: o.updateOne.filter.employee,
      date: o.updateOne.filter.date,
      ...o.updateOne.update.$set,
      conflicts: [],
    }))
  );

  roster.version += 1;
  roster.generatedAt = new Date();
  roster.notes = dto.notes || roster.notes;
  await roster.save();

  const entries = await RosterEntry.find({ roster: roster._id }).lean();
  const ctx = await contextFor(roster, entries);
  const { stats } = await recompute(roster, ctx);

  await audit('ROSTER_GENERATED', {
    entityType: 'ROSTER',
    entityId: roster._id,
    after: { mode, weekStart: roster.weekStart, employees: employees.length },
  }, ctxIn);

  return { roster: serializeRoster(roster), stats };
}

async function validate(actor, id) {
  const roster = await Roster.findById(id);
  if (!roster) throw new NotFoundError('Roster');
  await assertCanRead(actor, roster);
  const entries = await RosterEntry.find({ roster: roster._id }).lean();
  const ctx = await contextFor(roster, entries);
  const { result } = await recompute(roster, ctx);
  return {
    errors: result.errors,
    warnings: result.warnings,
    canPublish: result.errors.length === 0,
  };
}

async function publish(actor, id, { version, notes }, ctxIn) {
  const roster = await Roster.findById(id);
  if (!roster) throw new NotFoundError('Roster');
  if (roster.status === 'PUBLISHED' && Number(version) === roster.version) {
    return { roster: serializeRoster(roster), alreadyPublished: true };
  }
  if (Number(version) !== roster.version) {
    throw new ConflictError('STALE_ROSTER', 'This roster changed since you loaded it. Refresh and try again.');
  }

  const entries = await RosterEntry.find({ roster: roster._id }).lean();
  const ctx = await contextFor(roster, entries);
  const { result, stats } = await recompute(roster, ctx);

  if (result.errors.length) {
    throw new BusinessRuleError(
      'ROSTER_HAS_ERRORS',
      `Fix ${result.errors.length} blocking conflict${result.errors.length === 1 ? '' : 's'} before publishing`
    );
  }

  const prevPublished = await Roster.findOne({ department: roster.department, status: 'PUBLISHED', weekStart: roster.weekStart }).lean();
  const nextVersion = prevPublished && prevPublished._id.equals(roster._id)
    ? (await RosterVersion.countDocuments({ roster: roster._id })) + 1
    : 1;

  roster.status = 'PUBLISHED';
  roster.version += 1;
  roster.publishedBy = actor.userId;
  roster.publishedAt = new Date();
  if (notes) roster.notes = notes;
  await roster.save();

  const snapshot = entries.map((e) => ({
    employee: e.employee,
    date: e.date,
    type: e.type,
    shift: e.shift,
    startAt: e.startAt,
    endAt: e.endAt,
  }));
  const checksum = crypto.createHash('sha1').update(JSON.stringify(snapshot)).digest('hex');

  await RosterVersion.updateOne(
    { roster: roster._id, version: nextVersion },
    {
      $set: {
        snapshot,
        publishedBy: actor.userId,
        publishedAt: new Date(),
        recipientCount: new Set(entries.map((e) => String(e.employee))).size,
        checksum,
        diff: { added: 0, removed: 0, changed: snapshot.length },
      },
    },
    { upsert: true }
  );

  const emps = await Employee.find({ _id: { $in: snapshot.map((s) => s.employee) } }).select('firstName lastName').lean();
  const recipients = await recipientsForEmployees(emps);
  await notifyMany(
    recipients,
    {
      type: 'ROSTER_PUBLISHED',
      title: 'Your roster is published',
      body: `The roster for ${roster.weekStart} to ${roster.weekEnd} is now available.`,
      entityType: 'ROSTER',
      entityId: roster._id,
      actionUrl: '/my-roster',
      priority: 'HIGH',
    },
    (r) => `roster:${roster._id}:v${nextVersion}:${r.userId}`
  );

  await audit('ROSTER_PUBLISHED', {
    entityType: 'ROSTER',
    entityId: roster._id,
    after: { weekStart: roster.weekStart, version: nextVersion, stats },
  }, ctxIn);

  return { roster: serializeRoster(roster), stats, publishedVersion: nextVersion };
}

async function archive(actor, id, ctxIn) {
  const roster = await Roster.findById(id);
  if (!roster) throw new NotFoundError('Roster');
  roster.status = 'ARCHIVED';
  roster.version += 1;
  await roster.save();
  await audit('ROSTER_ARCHIVED', { entityType: 'ROSTER', entityId: roster._id }, ctxIn);
  return serializeRoster(roster.toObject());
}

/** The caller's own week — used by the employee "My Roster" screen. */
async function myWeek(actor, weekStart) {
  const start = mondayOf(weekStart || todayStr());
  const end = addDays(start, 6);
  const entries = await RosterEntry.find({ employee: actor.employeeId, date: { $gte: start, $lte: end } })
    .populate('roster', 'status weekStart weekEnd')
    .populate('shift', 'code name startTime endTime colour')
    .lean();

  const dates = weekDates(start);
  const holidays = await holidayMap(start, end, actor.departmentId);
  return {
    weekStart: start,
    weekEnd: end,
    days: dates.map((date) => {
      const entry = entries.find((e) => e.date === date);
      const holiday = holidays.get(date);
      return {
        date,
        dayOfWeek: dayOfWeek(date),
        label: DOW_LABELS[dayOfWeek(date)],
        isHoliday: Boolean(holiday),
        holidayName: holiday ? holiday.name : null,
        published: entry?.roster?.status === 'PUBLISHED',
        type: entry ? entry.type : null,
        shift: entry && entry.shift
          ? { code: entry.shift.code, name: entry.shift.name, startTime: entry.shift.startTime, endTime: entry.shift.endTime, colour: entry.shift.colour }
          : null,
        startAt: entry?.startAt || null,
        endAt: entry?.endAt || null,
      };
    }),
  };
}

module.exports = {
  ensureRoster,
  list,
  getById,
  matrix,
  upsertCells,
  generate,
  validate,
  publish,
  archive,
  myWeek,
  weekDates,
  serializeRoster,
};

