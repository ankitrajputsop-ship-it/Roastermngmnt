const {
  LeaveType,
  LeaveBalance,
  LeaveApplication,
  Employee,
  Counter,
} = require('../models');
const { LEAVE_STATUS, SCOPE, ROLES } = require('../config/constants');
const { ConflictError, NotFoundError, BusinessRuleError, ForbiddenError } = require('../utils/errors');
const {
  todayStr,
  addDays,
  dayOfWeek,
  diffDays,
  localToUtc,
  DOW_LABELS,
} = require('../utils/time');
const { holidayMap } = require('./holiday.service');
const { notify, notifyMany, adminRecipients, recipientsForEmployees } = require('./notification.service');
const { assertDepartmentScope, managedDepartmentIds } = require('./guards');
const { audit } = require('./audit.service');
const attendance = require('./attendance.service');
const { withTransaction, opt } = require('../utils/tx');

const PENDING = [LEAVE_STATUS.PENDING_MANAGER, LEAVE_STATUS.PENDING_ADMIN];

function serializeType(t) {
  return {
    id: t._id,
    name: t.name,
    code: t.code,
    isPaid: t.isPaid,
    annualAllocation: t.annualAllocation,
    maxDaysPerRequest: t.maxDaysPerRequest,
    maxConsecutiveDays: t.maxConsecutiveDays,
    minNoticeDays: t.minNoticeDays,
    maxBackdateDays: t.maxBackdateDays,
    requiresDocument: t.requiresDocument,
    requiresDocumentAfterDays: t.requiresDocumentAfterDays,
    excludeHolidays: t.excludeHolidays,
    excludeWeeklyOffs: t.excludeWeeklyOffs,
    allowHalfDay: t.allowHalfDay,
    balanceTracked: t.balanceTracked,
    colour: t.colour,
    status: t.status,
  };
}

async function types() {
  const rows = await LeaveType.find({ isDeleted: false, status: 'ACTIVE' }).sort({ name: 1 }).lean();
  return rows.map(serializeType);
}

/** available = allocated + carriedForward + adjusted − used − pending  (ADR-10). */
function serializeBalance(b) {
  const available = b.allocated + b.carriedForward + b.adjusted - b.used - b.pending;
  return {
    id: b._id,
    leaveType: b.leaveType && b.leaveType.name
      ? { id: b.leaveType._id, name: b.leaveType.name, code: b.leaveType.code, isPaid: b.leaveType.isPaid, colour: b.leaveType.colour }
      : b.leaveType,
    year: b.year,
    allocated: b.allocated,
    carriedForward: b.carriedForward,
    used: b.used,
    pending: b.pending,
    adjusted: b.adjusted,
    available,
  };
}

async function ensureBalances(employeeId, year) {
  const existing = await LeaveBalance.find({ employee: employeeId, year }).lean();
  if (existing.length) return existing;

  const list = await LeaveType.find({ status: 'ACTIVE', isDeleted: false, balanceTracked: true }).lean();
  if (!list.length) return [];
  const docs = await LeaveBalance.insertMany(
    list.map((t) => ({
      employee: employeeId,
      leaveType: t._id,
      year,
      allocated: t.annualAllocation,
      carriedForward: 0,
      used: 0,
      pending: 0,
    })),
    { ordered: false }
  ).catch(() => []);
  void docs;
  return LeaveBalance.find({ employee: employeeId, year }).lean();
}

async function balances(actor, employeeId, year) {
  const target = employeeId || actor.employeeId;
  if (String(target) !== String(actor.employeeId)) await assertDepartmentScope(actor, target);
  const y = Number(year) || Number(todayStr().slice(0, 4));
  const rows = await ensureBalances(target, y);
  const populated = await LeaveBalance.populate(rows, { path: 'leaveType', select: 'name code isPaid colour' });
  return populated.map(serializeBalance).filter((b) => b.leaveType);
}

/** Working days between two dates, honouring holidays and weekly offs. */
async function calculateDays(leaveType, fromDate, toDate, employee) {
  const holidays = await holidayMap(fromDate, toDate, employee.department);
  const excluded = [];
  let days = 0;
  for (let d = fromDate; d <= toDate; d = addDays(d, 1)) {
    const dow = dayOfWeek(d);
    if (leaveType.excludeHolidays && holidays.has(d)) {
      excluded.push(d);
      // eslint-disable-next-line no-continue
      continue;
    }
    if (leaveType.excludeWeeklyOffs && (employee.weeklyOffDays || [0, 6]).includes(dow)) {
      excluded.push(d);
      // eslint-disable-next-line no-continue
      continue;
    }
    days += 1;
  }
  return { days, excluded };
}

function serializeApp(a) {
  const emp = a.employee && a.employee.firstName ? a.employee : null;
  const lt = a.leaveType && a.leaveType.name ? a.leaveType : null;
  return {
    id: a._id,
    applicationNo: a.applicationNo,
    employee: emp
      ? { id: emp._id, name: `${emp.firstName} ${emp.lastName}`, employeeCode: emp.employeeCode, designation: emp.designation }
      : a.employee,
    department: a.department && a.department.name ? { id: a.department._id, name: a.department.name } : a.department,
    leaveType: lt ? { id: lt._id, name: lt.name, code: lt.code, colour: lt.colour, isPaid: lt.isPaid } : a.leaveType,
    fromDate: a.fromDate,
    toDate: a.toDate,
    totalDays: a.totalDays,
    excludedDates: a.excludedDates,
    isHalfDay: a.isHalfDay,
    halfDaySession: a.halfDaySession,
    reason: a.reason,
    status: a.status,
    currentStep: a.currentStep,
    approvalSteps: a.approvalSteps,
    managerDecision: a.managerDecision,
    adminDecision: a.adminDecision,
    createdAt: a.createdAt,
    cancelledAt: a.cancelledAt,
  };
}

async function apply(actor, dto, ctx) {
  const employee = actor.employee || (await Employee.findById(actor.employeeId).lean());
  if (!employee) throw new NotFoundError('Employee');
  if (employee.status !== 'ACTIVE') {
    throw new BusinessRuleError('EMPLOYEE_INACTIVE', 'Only active employees can apply for leave');
  }

  const leaveType = await LeaveType.findOne({ _id: dto.leaveTypeId, isDeleted: false, status: 'ACTIVE' }).lean();
  if (!leaveType) throw new BusinessRuleError('INVALID_LEAVE_TYPE', 'Choose an active leave type');

  const today = todayStr();
  if (dto.toDate < dto.fromDate) {
    throw new BusinessRuleError('INVALID_RANGE', 'The end date must be on or after the start date');
  }
  if (dto.isHalfDay && dto.fromDate !== dto.toDate) {
    throw new BusinessRuleError('HALF_DAY_RANGE', 'A half day must be a single date');
  }
  if (dto.isHalfDay && !leaveType.allowHalfDay) {
    throw new BusinessRuleError('HALF_DAY_NOT_ALLOWED', `${leaveType.name} does not support half days`);
  }

  const backdateLimit = addDays(today, -(leaveType.maxBackdateDays || 0));
  if (dto.fromDate < backdateLimit) {
    throw new BusinessRuleError(
      'BACKDATE_NOT_ALLOWED',
      `${leaveType.name} can only be applied up to ${leaveType.maxBackdateDays || 0} day(s) in the past`
    );
  }

  const notice = diffDays(today, dto.fromDate);
  if (leaveType.minNoticeDays && notice < leaveType.minNoticeDays) {
    throw new BusinessRuleError(
      'MIN_NOTICE_REQUIRED',
      `${leaveType.name} needs ${leaveType.minNoticeDays} day(s) notice`
    );
  }

  const overlap = await LeaveApplication.findOne({
    employee: employee._id,
    status: { $in: [...PENDING, LEAVE_STATUS.APPROVED] },
    fromDate: { $lte: dto.toDate },
    toDate: { $gte: dto.fromDate },
  }).lean();
  if (overlap) {
    throw new ConflictError('OVERLAPPING_LEAVE', `You already have a leave request covering ${overlap.fromDate}`);
  }

  const { days, excluded } = dto.isHalfDay
    ? { days: 0.5, excluded: [] }
    : await calculateDays(leaveType, dto.fromDate, dto.toDate, employee);

  if (days <= 0) {
    throw new BusinessRuleError(
      'NO_WORKING_DAYS',
      'The selected range only contains holidays and weekly offs'
    );
  }
  if (leaveType.maxDaysPerRequest && days > leaveType.maxDaysPerRequest) {
    throw new BusinessRuleError('MAX_DAYS_EXCEEDED', `${leaveType.name} allows at most ${leaveType.maxDaysPerRequest} day(s) per request`);
  }
  if (leaveType.maxConsecutiveDays && days > leaveType.maxConsecutiveDays) {
    throw new BusinessRuleError('MAX_CONSECUTIVE_EXCEEDED', `${leaveType.name} allows at most ${leaveType.maxConsecutiveDays} consecutive day(s)`);
  }
  if (leaveType.requiresDocument && days > (leaveType.requiresDocumentAfterDays || 2) && !dto.documentFileId) {
    throw new BusinessRuleError('DOCUMENT_REQUIRED', `A supporting document is required for more than ${leaveType.requiresDocumentAfterDays} day(s)`);
  }

  const year = Number(dto.fromDate.slice(0, 4));
  let balance = null;
  if (leaveType.balanceTracked) {
    await ensureBalances(employee._id, year);
    balance = await LeaveBalance.findOne({ employee: employee._id, leaveType: leaveType._id, year });
    const available = balance.allocated + balance.carriedForward + balance.adjusted - balance.used - balance.pending;
    if (available < days) {
      throw new BusinessRuleError(
        'INSUFFICIENT_BALANCE',
        `Only ${available} day(s) of ${leaveType.name} available, ${days} requested`
      );
    }
  }

  const manager = employee.reportingManager
    ? await Employee.findById(employee.reportingManager).select('_id role firstName lastName').lean()
    : null;
  const hasManager = Boolean(manager && manager.role !== ROLES.EMPLOYEE);

  const steps = [
    {
      step: 1,
      approverRole: 'MANAGER',
      approver: hasManager ? manager._id : null,
      decision: hasManager ? 'PENDING' : 'SKIPPED',
      assignedAt: new Date(),
    },
    { step: 2, approverRole: 'ADMIN', approver: null, decision: 'PENDING', assignedAt: new Date() },
  ];

  const seq = await Counter.next(`leave:${year}`);
  const applicationNo = `LV-${year}-${String(seq).padStart(4, '0')}`;

  const created = await withTransaction(async (session) => {
    const [app] = await LeaveApplication.create([{
      applicationNo,
      employee: employee._id,
      department: employee.department,
      leaveType: leaveType._id,
      fromDate: dto.fromDate,
      toDate: dto.toDate,
      fromDateObj: localToUtc(dto.fromDate, '00:00'),
      toDateObj: localToUtc(dto.toDate, '00:00'),
      totalDays: days,
      excludedDates: excluded,
      isHalfDay: Boolean(dto.isHalfDay),
      halfDaySession: dto.halfDaySession,
      reason: dto.reason,
      documentFileId: dto.documentFileId,
      status: hasManager ? LEAVE_STATUS.PENDING_MANAGER : LEAVE_STATUS.PENDING_ADMIN,
      currentStep: hasManager ? 0 : 1,
      approvalSteps: steps,
      balanceReserved: leaveType.balanceTracked ? days : 0,
    }], opt(session));

    if (balance) {
      await LeaveBalance.updateOne(
        { _id: balance._id },
        { $inc: { pending: days } },
        opt(session)
      );
    }
    return app;
  });

  if (hasManager) {
    const [recipient] = await recipientsForEmployees([manager._id]);
    if (recipient) {
      await notify({
        recipientId: recipient.userId,
        recipientRole: recipient.role,
        department: employee.department,
        type: 'LEAVE_REQUESTED',
        title: 'Leave request awaiting your approval',
        body: `${employee.firstName} ${employee.lastName} requested ${days} day(s) of ${leaveType.name} from ${dto.fromDate}.`,
        entityType: 'LEAVE',
        entityId: created._id,
        actionUrl: '/team/leave',
        priority: 'HIGH',
        idempotencyKey: `leave:submitted:${created._id}`,
      });
    }
  } else {
    await notifyMany(await adminRecipients(), {
      type: 'LEAVE_REQUESTED',
      title: 'Leave request awaiting your approval',
      body: `${employee.firstName} ${employee.lastName} requested ${days} day(s) of ${leaveType.name} from ${dto.fromDate}.`,
      entityType: 'LEAVE',
      entityId: created._id,
      actionUrl: '/admin/leave',
      priority: 'HIGH',
    }, (r) => `leave:submitted:${created._id}:${r.userId}`);
  }

  await audit('LEAVE_APPLIED', {
    entityType: 'LEAVE',
    entityId: created._id,
    after: { applicationNo, days, fromDate: dto.fromDate, toDate: dto.toDate },
  }, ctx);

  return getById(actor, created._id);
}

async function list(actor, { status, employeeId, from, to, page = 1, limit = 20, scope } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (from) filter.toDate = { $gte: from };
  if (to) filter.fromDate = { $lte: to };

  if (scope === 'mine' || actor.scope === SCOPE.SELF) {
    filter.employee = actor.employeeId;
  } else if (employeeId) {
    await assertDepartmentScope(actor, employeeId);
    filter.employee = employeeId;
  } else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids };
  }

  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    LeaveApplication.find(filter)
      .populate('employee', 'firstName lastName employeeCode designation')
      .populate('leaveType', 'name code colour isPaid')
      .populate('department', 'name code')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeaveApplication.countDocuments(filter),
  ]);
  return { rows: rows.map(serializeApp), total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function getById(actor, id) {
  const app = await LeaveApplication.findById(id)
    .populate('employee', 'firstName lastName employeeCode designation department')
    .populate('leaveType', 'name code colour isPaid')
    .populate('department', 'name code')
    .lean();
  if (!app) throw new NotFoundError('Leave application');

  if (actor.scope === SCOPE.SELF && String(app.employee._id) !== String(actor.employeeId)) {
    throw new ForbiddenError('OUT_OF_SCOPE');
  }
  if (actor.scope === SCOPE.DEPARTMENT) {
    await assertDepartmentScope(actor, app.employee._id);
  }
  return serializeApp(app);
}

/** Requests where the caller is the acting approver on the current step. */
async function inbox(actor, { page = 1, limit = 20 } = {}) {
  const filter = {
    status: actor.role === ROLES.ADMIN ? LEAVE_STATUS.PENDING_ADMIN : LEAVE_STATUS.PENDING_MANAGER,
    employee: { $ne: actor.employeeId },
  };
  if (actor.role === ROLES.MANAGER) {
    const ids = await managedDepartmentIds(actor);
    filter.$or = [
      { department: { $in: ids } },
      { 'approvalSteps.approver': actor.employeeId },
    ];
  }
  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    LeaveApplication.find(filter)
      .populate('employee', 'firstName lastName employeeCode designation')
      .populate('leaveType', 'name code colour')
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeaveApplication.countDocuments(filter),
  ]);
  return { rows: rows.map(serializeApp), total, page, limit };
}

async function decide(actor, id, { decision, comment }, ctx) {
  const app = await LeaveApplication.findById(id).populate('employee', 'firstName lastName employeeCode department reportingManager');
  if (!app) throw new NotFoundError('Leave application');
  if (!PENDING.includes(app.status)) {
    throw new BusinessRuleError('LEAVE_CLOSED', 'This request has already been decided');
  }
  if (String(app.employee._id) === String(actor.employeeId)) {
    throw new ForbiddenError('SELF_APPROVAL_FORBIDDEN', 'You cannot approve your own leave');
  }

  const step = app.approvalSteps[app.currentStep];
  if (!step) throw new BusinessRuleError('NO_PENDING_STEP', 'There is no approval step to act on');

  if (step.approverRole === 'MANAGER' && actor.role === ROLES.MANAGER) {
    await assertDepartmentScope(actor, app.employee._id, { requireManager: true });
  }
  if (step.approverRole === 'ADMIN' && actor.role !== ROLES.ADMIN) {
    throw new ForbiddenError('FORBIDDEN', 'Only an administrator can complete this step');
  }

  step.decision = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  step.comment = comment;
  step.decidedAt = new Date();
  step.approver = actor.employeeId;

  if (decision === 'REJECT') {
    app.status = step.approverRole === 'MANAGER' ? LEAVE_STATUS.REJECTED_MANAGER : LEAVE_STATUS.REJECTED_ADMIN;
    if (step.approverRole === 'MANAGER') app.managerDecision = { by: actor.employeeId, comment, at: new Date() };
    else app.adminDecision = { by: actor.employeeId, comment, at: new Date() };
    await releaseBalance(app, 'pending');
  } else if (step.approverRole === 'MANAGER') {
    app.managerDecision = { by: actor.employeeId, comment, at: new Date() };
    app.status = LEAVE_STATUS.PENDING_ADMIN;
    app.currentStep = 1;
  } else {
    app.adminDecision = { by: actor.employeeId, comment, at: new Date() };
    app.status = LEAVE_STATUS.APPROVED;
    app.balanceCommittedAt = new Date();
    await commitBalance(app);
  }

  await app.save();

  if (app.status === LEAVE_STATUS.APPROVED) {
    await backfillAttendance(app);
  }
  if (app.status === LEAVE_STATUS.PENDING_ADMIN) {
    await notifyMany(await adminRecipients(), {
      type: 'LEAVE_APPROVED_MANAGER',
      title: 'Leave request escalated to you',
      body: `${app.employee.firstName} ${app.employee.lastName}'s ${app.totalDays} day leave needs final approval.`,
      entityType: 'LEAVE',
      entityId: app._id,
      actionUrl: '/admin/leave',
      priority: 'HIGH',
    }, (r) => `leave:escalated:${app._id}:${r.userId}`);
  }

  const [recipient] = await recipientsForEmployees([app.employee._id]);
  if (recipient) {
    const approved = app.status === LEAVE_STATUS.APPROVED;
    const rejected = [LEAVE_STATUS.REJECTED_MANAGER, LEAVE_STATUS.REJECTED_ADMIN].includes(app.status);
    await notify({
      recipientId: recipient.userId,
      recipientRole: recipient.role,
      department: app.department,
      type: approved ? 'LEAVE_APPROVED' : rejected ? 'LEAVE_REJECTED' : 'LEAVE_PENDING',
      title: approved
        ? 'Leave approved'
        : rejected
        ? 'Leave rejected'
        : 'Leave moved to the next approver',
      body: approved
        ? `Your ${app.totalDays} day leave from ${app.fromDate} is approved.`
        : rejected
        ? `Your leave from ${app.fromDate} was rejected. ${comment || ''}`.trim()
        : `Your leave from ${app.fromDate} was approved by your manager and awaits final approval.`,
      entityType: 'LEAVE',
      entityId: app._id,
      actionUrl: '/my-leave',
      idempotencyKey: `leave:decision:${app._id}:${app.status}`,
    });
  }

  await audit('LEAVE_DECIDED', {
    entityType: 'LEAVE',
    entityId: app._id,
    after: { decision, step: step.approverRole, status: app.status },
  }, ctx);

  return getById(actor, app._id);
}

async function commitBalance(app) {
  if (!app.balanceReserved) return;
  const year = Number(app.fromDate.slice(0, 4));
  await LeaveBalance.updateOne(
    { employee: app.employee._id || app.employee, leaveType: app.leaveType, year },
    { $inc: { pending: -app.balanceReserved, used: app.balanceReserved } }
  );
}

async function releaseBalance(app, bucket) {
  if (!app.balanceReserved) return;
  const year = Number(app.fromDate.slice(0, 4));
  const inc = bucket === 'used' ? { used: -app.balanceReserved } : { pending: -app.balanceReserved };
  await LeaveBalance.updateOne(
    { employee: app.employee._id || app.employee, leaveType: app.leaveType, year },
    { $inc: inc }
  );
}

async function backfillAttendance(app) {
  const employeeId = app.employee._id || app.employee;
  for (let d = app.fromDate; d <= app.toDate; d = addDays(d, 1)) {
    // eslint-disable-next-line no-await-in-loop
    await attendance.recomputeDay(employeeId, d);
  }
  app.attendanceBackfilledAt = new Date();
  await app.save();
}

async function cancel(actor, id, { reason }, ctx) {
  const app = await LeaveApplication.findById(id).populate('employee', 'firstName lastName');
  if (!app) throw new NotFoundError('Leave application');
  if (String(app.employee._id) !== String(actor.employeeId) && actor.role !== ROLES.ADMIN) {
    throw new ForbiddenError('OUT_OF_SCOPE', 'You can only cancel your own leave');
  }
  if (app.status === LEAVE_STATUS.CANCELLED) {
    throw new BusinessRuleError('ALREADY_CANCELLED', 'This request is already cancelled');
  }
  if ([LEAVE_STATUS.REJECTED_MANAGER, LEAVE_STATUS.REJECTED_ADMIN].includes(app.status)) {
    throw new BusinessRuleError('LEAVE_CLOSED', 'A rejected request cannot be cancelled');
  }
  if (app.status === LEAVE_STATUS.APPROVED && app.fromDate <= todayStr()) {
    throw new BusinessRuleError('LEAVE_STARTED', 'Approved leave that has already started cannot be cancelled');
  }

  const wasApproved = app.status === LEAVE_STATUS.APPROVED;
  app.status = LEAVE_STATUS.CANCELLED;
  app.cancelledBy = actor.userId;
  app.cancelledAt = new Date();
  app.cancelReason = reason;
  await app.save();

  await releaseBalance(app, wasApproved ? 'used' : 'pending');
  if (wasApproved) await backfillAttendance(app);

  await audit('LEAVE_CANCELLED', {
    entityType: 'LEAVE',
    entityId: app._id,
    after: { reason, wasApproved },
  }, ctx);

  return getById(actor, app._id);
}

/** Admin balance adjustment with a mandatory reason. */
async function adjust(actor, dto, ctx) {
  const year = Number(dto.year) || Number(todayStr().slice(0, 4));
  await ensureBalances(dto.employeeId, year);
  const balance = await LeaveBalance.findOne({ employee: dto.employeeId, leaveType: dto.leaveTypeId, year });
  if (!balance) throw new NotFoundError('Leave balance');
  balance.adjusted += Number(dto.delta);
  balance.lastAdjustedBy = actor.userId;
  balance.lastAdjustmentReason = dto.reason;
  await balance.save();
  await audit('LEAVE_BALANCE_ADJUSTED', {
    entityType: 'LEAVE_BALANCE',
    entityId: balance._id,
    after: { delta: dto.delta, reason: dto.reason, year },
  }, ctx);
  return serializeBalance(await LeaveBalance.populate(balance, { path: 'leaveType', select: 'name code isPaid colour' }));
}

/** Team leave calendar — approved + pending, with holidays for context. */
async function calendar(actor, { from, to, departmentId } = {}) {
  const fromDate = from || todayStr();
  const toDate = to || addDays(fromDate, 30);

  const filter = {
    status: { $in: [...PENDING, LEAVE_STATUS.APPROVED] },
    fromDate: { $lte: toDate },
    toDate: { $gte: fromDate },
  };
  if (actor.scope === SCOPE.SELF) filter.employee = actor.employeeId;
  else if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    filter.department = { $in: ids };
  } else if (departmentId) filter.department = departmentId;

  const [apps, holidays] = await Promise.all([
    LeaveApplication.find(filter)
      .populate('employee', 'firstName lastName employeeCode')
      .populate('leaveType', 'name code colour')
      .lean(),
    holidayMap(fromDate, toDate, departmentId),
  ]);

  const employees = new Map();
  apps.forEach((a) => {
    if (!a.employee) return;
    const key = String(a.employee._id);
    if (!employees.has(key)) {
      employees.set(key, {
        id: a.employee._id,
        employeeCode: a.employee.employeeCode,
        name: `${a.employee.firstName} ${a.employee.lastName}`,
        leaves: [],
      });
    }
    employees.get(key).leaves.push({
      id: a._id,
      from: a.fromDate,
      to: a.toDate,
      days: a.totalDays,
      status: a.status,
      leaveType: a.leaveType ? { name: a.leaveType.name, code: a.leaveType.code, colour: a.leaveType.colour } : null,
    });
  });

  return {
    from: fromDate,
    to: toDate,
    employees: [...employees.values()],
    holidays: [...holidays.values()].map((h) => ({ date: h.date, name: h.name, type: h.type })),
    dayLabels: DOW_LABELS,
  };
}

/** Stats used by dashboards. */
async function stats(actor, { year } = {}) {
  const y = Number(year) || Number(todayStr().slice(0, 4));
  const match = { fromDate: { $gte: `${y}-01-01`, $lte: `${y}-12-31` } };
  if (actor.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(actor);
    match.department = { $in: ids };
  } else if (actor.scope === SCOPE.SELF) {
    match.employee = actor.employeeId;
  }
  const grouped = await LeaveApplication.aggregate([
    { $match: match },
    { $group: { _id: '$status', count: { $sum: 1 }, days: { $sum: '$totalDays' } } },
  ]);
  return grouped.reduce((acc, g) => ({ ...acc, [g._id]: { count: g.count, days: g.days } }), {});
}

module.exports = {
  types,
  balances,
  apply,
  list,
  getById,
  inbox,
  decide,
  cancel,
  adjust,
  calendar,
  stats,
  calculateDays,
  ensureBalances,
  serializeApp,
};

