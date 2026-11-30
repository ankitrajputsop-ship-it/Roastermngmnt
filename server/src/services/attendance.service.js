const {
  Attendance,
  AttendancePunch,
  AttendanceCorrection,
  Employee,
  Shift,
  RosterEntry,
  LeaveApplication,
  Holiday,
} = require('../models');
const { ATT_STATUS, CORRECTION_STATUS, SCOPE } = require('../config/constants');
const { ConflictError, NotFoundError, BusinessRuleError, ForbiddenError } = require('../utils/errors');
const {
  todayStr,
  addDays,
  dayOfWeek,
  resolveShiftInstance,
  minutesBetween,
  addMinutes,
  localToUtc,
  formatTime,
  diffDays,
} = require('../utils/time');
const { getSettings } = require('./settings.service');
const { managedDepartmentIds, assertDepartmentScope } = require('./guards');
const { audit } = require('./audit.service');
const { notify, notifyMany, recipientsForEmployees, adminRecipients } = require('./notification.service');

const HALF_DAY = 'HALF_DAY';

/* ------------------------------------------------------------------ schedule */

/**
 * Resolve what the employee was supposed to work (ADR-04): the published roster wins,
 * then the default shift. Holidays and weekly offs are always derived server-side.
 */
async function resolveSchedule(employee, workDate, settings) {
  const dow = dayOfWeek(workDate);
  const [entry, holiday] = await Promise.all([
    RosterEntry.findOne({ employee: employee._id, date: workDate })
      .populate({ path: 'roster', match: { status: 'PUBLISHED' }, select: 'status' })
      .lean(),
    Holiday.findOne({
      date: workDate,
      isDeleted: false,
      $or: [{ department: null }, { department: employee.department }],
    }).lean(),
  ]);

  const publishedEntry = entry && entry.roster ? entry : null;
  let shift = null;
  let shiftSource = 'NONE';
  let rosterType = null;

  if (publishedEntry) {
    rosterType = publishedEntry.type;
    if (publishedEntry.type === 'SHIFT' && publishedEntry.shift) {
      shift = await Shift.findById(publishedEntry.shift).lean();
      shiftSource = shift ? 'ROSTER' : 'NONE';
    }
  }

  if (!shift && rosterType !== 'OFF' && rosterType !== 'HOLIDAY' && employee.defaultShift) {
    shift = await Shift.findById(employee.defaultShift).lean();
    if (shift && shift.status !== 'ACTIVE') shift = null;
    if (shift) shiftSource = 'DEFAULT';
  }

  const isHoliday = Boolean(holiday) || rosterType === 'HOLIDAY';
  const isWeeklyOff = rosterType
    ? rosterType === 'OFF'
    : !isHoliday && (employee.weeklyOffDays || [0, 6]).includes(dow);

  const leave = await LeaveApplication.findOne({
    employee: employee._id,
    status: 'APPROVED',
    fromDate: { $lte: workDate },
    toDate: { $gte: workDate },
  })
    .select('_id leaveType isHalfDay')
    .lean();

  let startAt = null;
  let endAt = null;
  let paidMinutes = 0;
  if (shift) {
    const inst = resolveShiftInstance(shift, workDate);
    startAt = inst.startAt;
    endAt = inst.endAt;
    paidMinutes = Math.max(0, minutesBetween(inst.startAt, inst.endAt) - (shift.breakMinutes || 0));
  }

  return {
    shift,
    shiftSource,
    rosterEntry: publishedEntry ? publishedEntry._id : null,
    rosterType,
    startAt,
    endAt,
    paidMinutes,
    holiday: holiday || (isHoliday ? { name: 'Holiday' } : null),
    isHoliday,
    isWeeklyOff,
    leave: leave || null,
    graceMinutes: shift?.graceMinutes ?? 10,
  };
}

/* -------------------------------------------------------------------- totals */

function computeTotals(sessions, schedule, settings) {
  let worked = 0;
  let open = false;
  let firstIn = null;
  let lastOut = null;

  sessions.forEach((s) => {
    if (!firstIn || s.inAt < firstIn) firstIn = s.inAt;
    if (!s.closed) {
      open = true;
      return;
    }
    worked += Math.max(0, minutesBetween(s.inAt, s.outAt));
    if (!lastOut || s.outAt > lastOut) lastOut = s.outAt;
  });

  const breakMinutes = sessions.length ? Math.min(worked, schedule.shift?.breakMinutes || 0) : 0;
  worked = Math.max(0, worked - breakMinutes);

  let late = 0;
  let early = 0;
  if (schedule.startAt && firstIn) {
    late = Math.max(0, -minutesBetween(schedule.startAt, addMinutes(firstIn, schedule.graceMinutes)));
  }
  if (schedule.endAt && lastOut) {
    early = Math.max(0, minutesBetween(lastOut, schedule.endAt));
  }
  const overtime = Math.max(
    0,
    worked - schedule.paidMinutes - (settings.overtimeThresholdMinutes || 15)
  );

  return {
    workedMinutes: worked,
    breakMinutes,
    lateMinutes: late,
    earlyMinutes: early,
    overtimeMinutes: overtime,
    firstInAt: firstIn,
    lastOutAt: lastOut,
    hasOpenSession: open,
  };
}

/**
 * Single source of truth for the attendance status (docs/06-lld-modules.md §6).
 * Absent is never written before start + grace + offset — NOT_STARTED covers that gap.
 */
function deriveStatus({ schedule, totals, sessions, hasPendingCorrection, now, settings }) {
  const worked = sessions.length > 0;

  if (hasPendingCorrection && !worked) return ATT_STATUS.PENDING_CORRECTION;
  if (!worked) {
    if (schedule.leave) return ATT_STATUS.LEAVE;
    if (schedule.isHoliday) return ATT_STATUS.HOLIDAY;
    if (schedule.isWeeklyOff) return ATT_STATUS.WEEKLY_OFF;
    if (!schedule.startAt) return ATT_STATUS.NOT_STARTED;

    const absentAt = addMinutes(
      addMinutes(schedule.startAt, schedule.graceMinutes),
      settings.autoAbsentOffsetMinutes || 15
    );
    return now < absentAt ? ATT_STATUS.NOT_STARTED : ATT_STATUS.ABSENT;
  }

  // Worked — half day is judged on paid minutes, not on arrival.
  const threshold = schedule.paidMinutes * ((settings.halfDayThresholdPercent || 50) / 100);
  if (schedule.paidMinutes > 0 && totals.workedMinutes < threshold && !totals.hasOpenSession) {
    return HALF_DAY;
  }
  if (totals.lateMinutes > 0) return ATT_STATUS.LATE;
  return ATT_STATUS.PRESENT;
}

/* ----------------------------------------------------------------- retrieval */

async function getOrCreate(employee, workDate) {
  const settings = await getSettings();
  const schedule = await resolveSchedule(employee, workDate, settings);

  let att = await Attendance.findOne({ employee: employee._id, workDate });
  if (!att) {
    att = await Attendance.findOneAndUpdate(
      { employee: employee._id, workDate },
      {
        $setOnInsert: {
          employee: employee._id,
          department: employee.department,
          workDate,
          dateObj: localToUtc(workDate, '00:00'),
          shift: schedule.shift?._id || null,
          shiftSource: schedule.shiftSource,
          rosterEntry: schedule.rosterEntry,
          scheduledStart: schedule.startAt,
          scheduledEnd: schedule.endAt,
          scheduledPaidMinutes: schedule.paidMinutes,
          status: ATT_STATUS.NOT_STARTED,
        },
      },
      { upsert: true, new: true }
    );
  }
  return { att, schedule, settings };
}

function serialize(att) {
  return {
    id: att._id,
    workDate: att.workDate,
    status: att.status,
    shift: att.shift ? { id: att.shift._id || att.shift, code: att.shift.code, name: att.shift.name } : null,
    shiftSource: att.shiftSource,
    scheduledStart: att.scheduledStart,
    scheduledEnd: att.scheduledEnd,
    firstInAt: att.firstInAt,
    lastOutAt: att.lastOutAt,
    firstInLabel: formatTime(att.firstInAt),
    lastOutLabel: formatTime(att.lastOutAt),
    sessions: (att.sessions || []).map((s) => ({
      inAt: s.inAt,
      outAt: s.outAt,
      closed: s.closed,
      autoClosed: s.autoClosed,
      source: s.source,
      inLabel: formatTime(s.inAt),
      outLabel: formatTime(s.outAt),
    })),
    workedMinutes: att.workedMinutes,
    lateMinutes: att.lateMinutes,
    earlyMinutes: att.earlyMinutes,
    overtimeMinutes: att.overtimeMinutes,
    isOffDayWorked: att.isOffDayWorked,
    hasCorrection: att.hasCorrection,
    leaveApplication: att.leaveApplication,
  };
}

/** Candidate work dates around "now" so night shifts attribute punches to the correct day. */
async function workingDatesFor(employee) {
  const today = todayStr();
  const yesterday = addDays(today, -1);
  const settings = await getSettings();
  const now = new Date();
  const out = [];
  for (const date of [yesterday, today]) {
    // eslint-disable-next-line no-await-in-loop
    const schedule = await resolveSchedule(employee, date, settings);
    if (!schedule.startAt || !schedule.endAt) continue;
    const from = addMinutes(schedule.startAt, -(settings.punchWindowBeforeMinutes || 60));
    const to = addMinutes(schedule.endAt, settings.punchWindowAfterMinutes || 240);
    if (now >= from && now <= to) out.push({ date, schedule });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/* --------------------------------------------------------------------- punch */

async function rebuild(att, schedule, settings, extra = {}) {
  const totals = computeTotals(att.sessions, schedule, settings);
  const hasPendingCorrection = await AttendanceCorrection.exists({
    employee: att.employee,
    workDate: att.workDate,
    status: CORRECTION_STATUS.PENDING_MANAGER,
  });

  const status = deriveStatus({
    schedule,
    totals,
    sessions: att.sessions,
    hasPendingCorrection: Boolean(hasPendingCorrection),
    now: new Date(),
    settings,
  });

  Object.assign(att, totals, extra, {
    shift: schedule.shift?._id || null,
    shiftSource: schedule.shiftSource,
    rosterEntry: schedule.rosterEntry,
    scheduledStart: schedule.startAt,
    scheduledEnd: schedule.endAt,
    scheduledPaidMinutes: schedule.paidMinutes,
    leaveApplication: schedule.leave?._id || null,
    status,
    isOffDayWorked: Boolean(att.sessions.length && (schedule.isHoliday || schedule.isWeeklyOff)),
    computedAt: new Date(),
  });
  await att.save();
  return att;
}

async function punchIn(actor, { source = 'WEB', ip, userAgent } = {}) {
  const employee = actor.employee || (await Employee.findById(actor.employeeId).lean());
  if (!employee) throw new NotFoundError('Employee');
  if (employee.status !== 'ACTIVE') {
    throw new BusinessRuleError('EMPLOYEE_INACTIVE', 'Your account is not active');
  }

  const settings = await getSettings();
  const candidates = await workingDatesFor(employee);
  const target = candidates[0];
  if (!target) {
    throw new BusinessRuleError(
      'OUTSIDE_PUNCH_WINDOW',
      'Punching is only allowed around your scheduled shift'
    );
  }

  const { att } = await getOrCreate(employee, target.date);
  if (att.sessions.some((s) => !s.closed)) {
    throw new ConflictError('ALREADY_PUNCHED_IN', 'You already have an open punch-in');
  }

  const now = new Date();
  att.sessions.push({ inAt: now, closed: false, source });
  await AttendancePunch.create({
    employee: employee._id,
    attendance: att._id,
    workDate: target.date,
    type: 'IN',
    at: now,
    source,
    sessionIndex: att.sessions.length - 1,
    ip,
    userAgent,
    createdBy: actor.userId,
  });

  await rebuild(att, target.schedule, settings);
  await audit('ATTENDANCE_PUNCH_IN', {
    entityType: 'ATTENDANCE',
    entityId: att._id,
    after: { workDate: target.date, at: now },
  }, { userId: actor.userId, role: actor.role, ip, requestId: null });

  return { attendance: serialize(att), workDate: target.date };
}

async function punchOut(actor, { source = 'WEB', ip, userAgent } = {}) {
  const employee = actor.employee || (await Employee.findById(actor.employeeId).lean());
  if (!employee) throw new NotFoundError('Employee');

  const settings = await getSettings();
  const open = await Attendance.findOne({
    employee: employee._id,
    workDate: { $in: [todayStr(), addDays(todayStr(), -1)] },
    'sessions.closed': false,
  }).sort({ dateObj: -1 });

  if (!open) throw new BusinessRuleError('NOT_PUNCHED_IN', 'There is no open punch-in to close');

  const idx = open.sessions.findIndex((s) => !s.closed);
  const session = open.sessions[idx];
  const now = new Date();
  const elapsed = minutesBetween(session.inAt, now);
  const autoClosed = elapsed > (settings.maxSessionHours || 16) * 60;

  open.sessions[idx].outAt = now;
  open.sessions[idx].closed = true;
  open.sessions[idx].autoClosed = autoClosed;

  await AttendancePunch.create({
    employee: employee._id,
    attendance: open._id,
    workDate: open.workDate,
    type: 'OUT',
    at: now,
    source,
    sessionIndex: idx,
    ip,
    userAgent,
    reason: autoClosed ? 'AUTO_CLOSED_MAX_SESSION' : undefined,
    createdBy: actor.userId,
  });

  const schedule = await resolveSchedule(employee, open.workDate, settings);
  await rebuild(open, schedule, settings);

  await audit('ATTENDANCE_PUNCH_OUT', {
    entityType: 'ATTENDANCE',
    entityId: open._id,
    after: { workDate: open.workDate, at: now, autoClosed },
  }, { userId: actor.userId, role: actor.role, ip, requestId: null });

  return { attendance: serialize(open), workDate: open.workDate, autoClosed };
}

/** Punch card for the caller: today's schedule, live session state and the week strip. */
async function todayCard(actor) {
  const employee = actor.employee || (await Employee.findById(actor.employeeId).lean());
  if (!employee) throw new NotFoundError('Employee');

  const workDate = todayStr();
  const settings = await getSettings();
  const schedule = await resolveSchedule(employee, workDate, settings);
  const { att } = await getOrCreate(employee, workDate);

  const weekStart = addDays(workDate, -dayOfWeek(workDate) + (dayOfWeek(workDate) === 0 ? -6 : 1));
  const week = await Attendance.find({
    employee: employee._id,
    workDate: { $gte: weekStart, $lte: addDays(weekStart, 6) },
  }).lean();
  const byDate = new Map(week.map((w) => [w.workDate, w]));

  return {
    workDate,
    now: new Date(),
    schedule: {
      shift: schedule.shift ? { id: schedule.shift._id, code: schedule.shift.code, name: schedule.shift.name, startTime: schedule.shift.startTime, endTime: schedule.shift.endTime, colour: schedule.shift.colour } : null,
      startAt: schedule.startAt,
      endAt: schedule.endAt,
      source: schedule.shiftSource,
      isHoliday: schedule.isHoliday,
      isWeeklyOff: schedule.isWeeklyOff,
      leave: Boolean(schedule.leave),
      holidayName: schedule.holiday?.name || null,
      graceMinutes: schedule.graceMinutes,
    },
    attendance: serialize(att),
    hasOpenSession: att.sessions.some((s) => !s.closed),
    week: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i);
      const doc = byDate.get(date);
      return { date, dayOfWeek: dayOfWeek(date), status: doc ? doc.status : null, workedMinutes: doc?.workedMinutes || 0 };
    }),
  };
}

/* --------------------------------------------------------------------- lists */

async function listForEmployee(actor, employeeId, { from, to } = {}) {
  const target = employeeId || actor.employeeId;
  if (String(target) !== String(actor.employeeId)) {
    await assertDepartmentScope(actor, target);
  }
  const now = new Date();
  const toDate = to || todayStr();
  const fromDate = from || addDays(toDate, -30);
  if (diffDays(fromDate, toDate) > 400) {
    throw new BusinessRuleError('RANGE_TOO_LARGE', 'Please request a range of 400 days or less');
  }

  const rows = await Attendance.find({
    employee: target,
    workDate: { $gte: fromDate, $lte: toDate },
  }).sort({ workDate: -1 }).lean();

  const byDate = new Map(rows.map((r) => [r.workDate, r]));

  // Fill the gap so off days and not-started days are visible in the UI.
  const filled = [];
  if (rows.length < 400) {
    for (let d = fromDate; d <= toDate; d = addDays(d, 1)) {
      const doc = byDate.get(d);
      filled.push(doc ? serialize(doc) : { workDate: d, status: null, sessions: [], workedMinutes: 0 });
    }
  }

  return {
    from: fromDate,
    to: toDate,
    rows: rows.length >= 400 ? rows.map(serialize) : filled.reverse(),
    summary: summarize(rows, fromDate, toDate, now),
  };
}

function summarize(rows, from, to, now) {
  const counts = {};
  Object.values(ATT_STATUS).forEach((s) => { counts[s] = 0; });
  let workedMinutes = 0;
  let overtimeMinutes = 0;
  rows.forEach((r) => {
    counts[r.status] = (counts[r.status] || 0) + 1;
    workedMinutes += r.workedMinutes || 0;
    overtimeMinutes += r.overtimeMinutes || 0;
  });
  return { counts, workedMinutes, overtimeMinutes, days: diffDays(from, to) + 1, generatedAt: now };
}

async function teamDaily(actor, { date, departmentId, status } = {}) {
  const workDate = date || todayStr();
  const filter = { workDate };
  if (status) filter.status = status;

  if (actor.scope === SCOPE.SELF) {
    filter.employee = actor.employeeId;
  } else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids };
  } else if (departmentId) {
    filter.department = departmentId;
  }

  const empFilter = { isDeleted: false, status: 'ACTIVE' };
  if (filter.department) empFilter.department = filter.department;
  if (filter.employee) empFilter._id = filter.employee;
  const employees = await Employee.find(empFilter)
    .select('employeeCode firstName lastName designation department')
    .populate('department', 'name code')
    .sort({ employeeCode: 1 })
    .lean();

  const rows = await Attendance.find(filter).populate('shift', 'code name').lean();
  const byEmployee = new Map(rows.map((r) => [String(r.employee), r]));

  const out = [];
  for (const emp of employees) {
    const doc = byEmployee.get(String(emp._id));
    if (!doc) {
      const schedule = await resolveSchedule(emp, workDate, await getSettings());
      const idle = schedule.leave
        ? ATT_STATUS.LEAVE
        : schedule.isHoliday
        ? ATT_STATUS.HOLIDAY
        : schedule.isWeeklyOff
        ? ATT_STATUS.WEEKLY_OFF
        : ATT_STATUS.NOT_STARTED;
      out.push({
        employee: { id: emp._id, employeeCode: emp.employeeCode, name: `${emp.firstName} ${emp.lastName}`, designation: emp.designation, department: emp.department?.name },
        attendance: { workDate, status: idle, sessions: [], workedMinutes: 0, lateMinutes: 0 },
      });
      // eslint-disable-next-line no-continue
      continue;
    }
    if (status && doc.status !== status) continue;
    out.push({
      employee: { id: emp._id, employeeCode: emp.employeeCode, name: `${emp.firstName} ${emp.lastName}`, designation: emp.designation, department: emp.department?.name },
      attendance: serialize(doc),
    });
  }

  const tally = {};
  out.forEach((o) => { tally[o.attendance.status] = (tally[o.attendance.status] || 0) + 1; });
  return { date: workDate, rows: out, tally };
}

/* --------------------------------------------------------------- corrections */

async function requestCorrection(actor, dto, ctx) {
  const employee = actor.employee || (await Employee.findById(actor.employeeId).lean());
  const att = await Attendance.findOne({ employee: employee._id, workDate: dto.workDate });
  if (!att) throw new NotFoundError('Attendance record for that date');

  const existing = await AttendanceCorrection.exists({
    employee: employee._id,
    workDate: dto.workDate,
    status: CORRECTION_STATUS.PENDING_MANAGER,
  });
  if (existing) throw new ConflictError('CORRECTION_ALREADY_PENDING', 'A correction for this date is already awaiting approval');

  if (dto.requestedInAt && dto.requestedOutAt && new Date(dto.requestedOutAt) <= new Date(dto.requestedInAt)) {
    throw new BusinessRuleError('INVALID_CORRECTION_WINDOW', 'Punch-out must be after punch-in');
  }

  const manager = employee.reportingManager
    ? await Employee.findById(employee.reportingManager).select('_id role').lean()
    : null;

  const doc = await AttendanceCorrection.create({
    employee: employee._id,
    department: employee.department,
    attendance: att._id,
    workDate: dto.workDate,
    type: dto.type,
    originalValues: {
      firstInAt: att.firstInAt,
      lastOutAt: att.lastOutAt,
      sessions: att.sessions,
    },
    requestedInAt: dto.requestedInAt,
    requestedOutAt: dto.requestedOutAt,
    reason: dto.reason,
    status: CORRECTION_STATUS.PENDING_MANAGER,
    currentStep: 0,
    approvalSteps: [{
      step: 1,
      approverRole: 'MANAGER',
      approver: manager && manager.role !== 'EMPLOYEE' ? manager._id : null,
      decision: 'PENDING',
      assignedAt: new Date(),
    }],
  });

  att.hasCorrection = true;
  if (!att.sessions.length) att.status = ATT_STATUS.PENDING_CORRECTION;
  await att.save();

  if (manager && manager.role !== 'EMPLOYEE') {
    const [recipient] = await recipientsForEmployees([manager._id]);
    if (recipient) {
      await notify({
        recipientId: recipient.userId,
        recipientRole: recipient.role,
        department: employee.department,
        type: 'CORRECTION_REQUESTED',
        title: 'Attendance correction awaiting you',
        body: `${employee.firstName} ${employee.lastName} requested a correction for ${dto.workDate}.`,
        entityType: 'CORRECTION',
        entityId: doc._id,
        actionUrl: '/team/attendance',
        priority: 'NORMAL',
        idempotencyKey: `correction:created:${doc._id}`,
      });
    }
  } else {
    const admins = await adminRecipients();
    await notifyMany(admins, {
      type: 'CORRECTION_REQUESTED',
      title: 'Attendance correction awaiting you',
      body: `${employee.firstName} ${employee.lastName} requested a correction for ${dto.workDate}.`,
      entityType: 'CORRECTION',
      entityId: doc._id,
      actionUrl: '/admin/attendance',
    }, (r) => `correction:created:${doc._id}:${r.userId}`);
  }

  await audit('CORRECTION_REQUESTED', {
    entityType: 'CORRECTION',
    entityId: doc._id,
    after: { workDate: dto.workDate, type: dto.type },
  }, ctx);

  return serializeCorrection(doc);
}

function serializeCorrection(doc) {
  return {
    id: doc._id,
    workDate: doc.workDate,
    type: doc.type,
    reason: doc.reason,
    status: doc.status,
    requestedInAt: doc.requestedInAt,
    requestedOutAt: doc.requestedOutAt,
    createdAt: doc.createdAt,
    employee: doc.employee && doc.employee.firstName
      ? { id: doc.employee._id, name: `${doc.employee.firstName} ${doc.employee.lastName}`, employeeCode: doc.employee.employeeCode }
      : doc.employee,
    approvalSteps: doc.approvalSteps,
  };
}

async function listCorrections(actor, { status, page = 1, limit = 20 } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (actor.scope === SCOPE.SELF) filter.employee = actor.employeeId;
  else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids };
  }
  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    AttendanceCorrection.find(filter)
      .populate('employee', 'firstName lastName employeeCode')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AttendanceCorrection.countDocuments(filter),
  ]);
  return { rows: rows.map(serializeCorrection), total, page, limit };
}

async function decideCorrection(actor, id, { decision, comment }, ctx) {
  const doc = await AttendanceCorrection.findById(id).populate('employee', 'firstName lastName employeeCode reportingManager');
  if (!doc) throw new NotFoundError('Correction');
  if (doc.status !== CORRECTION_STATUS.PENDING_MANAGER) {
    throw new BusinessRuleError('CORRECTION_CLOSED', 'This correction has already been decided');
  }
  if (String(doc.employee._id) === String(actor.employeeId)) {
    throw new ForbiddenError('SELF_APPROVAL_FORBIDDEN', 'You cannot decide your own correction');
  }
  if (actor.scope !== SCOPE.GLOBAL) {
    await assertDepartmentScope(actor, doc.employee._id, { requireManager: true });
  }

  const step = doc.approvalSteps[0];
  step.decision = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  step.comment = comment;
  step.decidedAt = new Date();
  step.approver = actor.employeeId;

  if (decision === 'APPROVE') {
    doc.status = CORRECTION_STATUS.APPROVED;
    doc.appliedAt = new Date();
    await applyCorrection(doc, actor);
  } else {
    doc.status = CORRECTION_STATUS.REJECTED;
  }
  await doc.save();

  const [recipient] = await recipientsForEmployees([doc.employee._id]);
  if (recipient) {
    await notify({
      recipientId: recipient.userId,
      recipientRole: recipient.role,
      department: doc.department,
      type: decision === 'APPROVE' ? 'CORRECTION_APPROVED' : 'CORRECTION_REJECTED',
      title: `Attendance correction ${decision === 'APPROVE' ? 'approved' : 'rejected'}`,
      body: `Your correction for ${doc.workDate} was ${decision === 'APPROVE' ? 'approved' : 'rejected'}.`,
      entityType: 'CORRECTION',
      entityId: doc._id,
      actionUrl: '/my-attendance',
      idempotencyKey: `correction:decided:${doc._id}`,
    });
  }

  await audit(`CORRECTION_${decision === 'APPROVE' ? 'APPROVED' : 'REJECTED'}`, {
    entityType: 'CORRECTION',
    entityId: doc._id,
    after: { workDate: doc.workDate, comment },
  }, ctx);

  return serializeCorrection(doc);
}

/** Applying a correction appends punches — history is never rewritten (ADR-05). */
async function applyCorrection(doc, actor) {
  const employee = await Employee.findById(doc.employee._id || doc.employee).lean();
  const settings = await getSettings();
  const { att, schedule } = await getOrCreate(employee, doc.workDate);

  const before = { sessions: JSON.parse(JSON.stringify(att.sessions)) };

  if (doc.requestedInAt && doc.requestedOutAt) {
    att.sessions.push({
      inAt: doc.requestedInAt,
      outAt: doc.requestedOutAt,
      closed: true,
      autoClosed: false,
      source: 'CORRECTION',
    });
  } else if (doc.requestedInAt) {
    att.sessions.push({ inAt: doc.requestedInAt, outAt: null, closed: false, source: 'CORRECTION' });
  } else if (doc.requestedOutAt) {
    const lastIdx = att.sessions.length - 1;
    if (lastIdx >= 0) {
      att.sessions[lastIdx].outAt = doc.requestedOutAt;
      att.sessions[lastIdx].closed = true;
      att.sessions[lastIdx].autoClosed = false;
    }
  }

  att.originalValues = before;
  att.hasCorrection = true;
  await rebuild(att, schedule, settings, { hasCorrection: true });

  const punches = [];
  if (doc.requestedInAt) {
    punches.push({
      employee: employee._id,
      attendance: att._id,
      workDate: doc.workDate,
      type: 'IN',
      at: doc.requestedInAt,
      source: 'CORRECTION',
      correctionRequest: doc._id,
      reason: doc.reason,
      createdBy: actor.userId,
    });
  }
  if (doc.requestedOutAt) {
    punches.push({
      employee: employee._id,
      attendance: att._id,
      workDate: doc.workDate,
      type: 'OUT',
      at: doc.requestedOutAt,
      source: 'CORRECTION',
      correctionRequest: doc._id,
      reason: doc.reason,
      createdBy: actor.userId,
    });
  }
  if (punches.length) await AttendancePunch.insertMany(punches);
}

/* ------------------------------------------------------------------ scheduler */

/** Called by the cron job: convert NOT_STARTED to ABSENT once the grace window is gone. */
async function markAbsences(now = new Date()) {
  const settings = await getSettings();
  const today = todayStr();
  const dates = [addDays(today, -1), today];

  const employees = await Employee.find({ status: 'ACTIVE', isDeleted: false })
    .select('employeeCode firstName lastName department weeklyOffDays defaultShift')
    .lean();

  let updated = 0;
  for (const employee of employees) {
    for (const workDate of dates) {
      // eslint-disable-next-line no-await-in-loop
      const { att, schedule } = await getOrCreate(employee, workDate);
      if (att.status !== ATT_STATUS.NOT_STARTED) continue;
      if (!schedule.startAt) continue;
      const absentAt = addMinutes(addMinutes(schedule.startAt, schedule.graceMinutes), settings.autoAbsentOffsetMinutes || 15);
      if (now < absentAt) continue;
      att.status = ATT_STATUS.ABSENT;
      att.computedAt = new Date();
      // eslint-disable-next-line no-await-in-loop
      await att.save();
      updated += 1;
    }
  }
  return { updated };
}

/** Close forgotten punch-outs so the day can be evaluated. */
async function closeStaleSessions(now = new Date()) {
  const settings = await getSettings();
  const cutoff = addMinutes(now, -(settings.maxSessionHours || 16) * 60);
  const docs = await Attendance.find({ 'sessions.closed': false, updatedAt: { $lt: cutoff } });
  let closed = 0;
  for (const att of docs) {
    const idx = att.sessions.findIndex((s) => !s.closed);
    if (idx < 0) continue;
    att.sessions[idx].outAt = new Date(att.sessions[idx].inAt.getTime() + (settings.maxSessionHours || 16) * 3600000);
    att.sessions[idx].closed = true;
    att.sessions[idx].autoClosed = true;
    const employee = await Employee.findById(att.employee).lean();
    if (employee) {
      // eslint-disable-next-line no-await-in-loop
      const schedule = await resolveSchedule(employee, att.workDate, settings);
      // eslint-disable-next-line no-await-in-loop
      await rebuild(att, schedule, settings);
    } else {
      // eslint-disable-next-line no-await-in-loop
      await att.save();
    }
    closed += 1;
  }
  return { closed };
}

/** Rebuild a single day after a leave or roster change. Idempotent. */
async function recomputeDay(employeeId, workDate) {
  const employee = await Employee.findById(employeeId).lean();
  if (!employee) return null;
  const settings = await getSettings();
  const { att, schedule } = await getOrCreate(employee, workDate);
  return rebuild(att, schedule, settings);
}

/** Daily/monthly aggregate for the employee profile. */
async function attendanceSummary(employeeId, month) {
  const ym = month || todayStr().slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const from = `${ym}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${ym}-${String(lastDay).padStart(2, '0')}`;
  const rows = await Attendance.find({ employee: employeeId, workDate: { $gte: from, $lte: to } }).lean();
  return { month: ym, ...summarize(rows, from, to, new Date()) };
}

module.exports = {
  resolveSchedule,
  getOrCreate,
  computeTotals,
  deriveStatus,
  serialize,
  punchIn,
  punchOut,
  todayCard,
  listForEmployee,
  teamDaily,
  requestCorrection,
  listCorrections,
  decideCorrection,
  markAbsences,
  closeStaleSessions,
  recomputeDay,
  attendanceSummary,
};

