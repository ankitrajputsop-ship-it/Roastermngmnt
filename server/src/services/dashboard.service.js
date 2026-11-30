const {
  Employee,
  Department,
  Shift,
  Attendance,
  LeaveApplication,
  AttendanceCorrection,
  Roster,
  AuditLog,
  Holiday,
} = require('../models');
const { SCOPE, LEAVE_STATUS, ATT_STATUS } = require('../config/constants');
const { todayStr, addDays, mondayOf, diffDays } = require('../utils/time');
const { managedDepartmentIds } = require('./guards');
const { getSettings } = require('./settings.service');

async function scopeDepartments(actor, departmentId) {
  if (actor.scope === SCOPE.GLOBAL) {
    if (!departmentId) return null;
    return [departmentId];
  }
  if (actor.scope === SCOPE.SELF) return [];
  return managedDepartmentIds(actor);
}

async function overview(actor, { departmentId } = {}) {
  const today = todayStr();
  const weekStart = mondayOf(today);
  const deptIds = await scopeDepartments(actor, departmentId);
  const settings = await getSettings();

  const employeeFilter = { isDeleted: false };
  const attendanceFilter = { workDate: today };
  const leaveFilter = { status: { $in: [LEAVE_STATUS.PENDING_MANAGER, LEAVE_STATUS.PENDING_ADMIN] } };
  const rosterFilter = { weekStart };

  if (deptIds) {
    employeeFilter.department = { $in: deptIds };
    attendanceFilter.department = { $in: deptIds };
    leaveFilter.department = { $in: deptIds };
    rosterFilter.department = { $in: deptIds };
  }

  const [
    headcount,
    activeEmployees,
    departments,
    shifts,
    attendances,
    pendingLeaves,
    pendingCorrections,
    rosters,
    holidays,
  ] = await Promise.all([
    Employee.countDocuments({ ...employeeFilter, status: 'ACTIVE' }),
    Employee.countDocuments({ ...employeeFilter, status: 'ACTIVE' }),
    Department.countDocuments({ isDeleted: false, status: 'ACTIVE' }),
    Shift.countDocuments({ isDeleted: false, status: 'ACTIVE' }),
    Attendance.find(attendanceFilter).select('status employee').lean(),
    LeaveApplication.find(leaveFilter).select('status totalDays').lean(),
    AttendanceCorrection.find({ status: 'PENDING_MANAGER' }).select('_id').lean(),
    Roster.find(rosterFilter).select('status department').lean(),
    Holiday.find({
      date: { $gte: today, $lte: addDays(today, 30) },
      isDeleted: false,
    }).sort({ date: 1 }).limit(5).lean(),
  ]);

  const tally = {};
  Object.values(ATT_STATUS).forEach((s) => { tally[s] = 0; });
  attendances.forEach((a) => { tally[a.status] = (tally[a.status] || 0) + 1; });

  const present = (tally.PRESENT || 0) + (tally.LATE || 0) + (tally.HALF_DAY || 0);
  const marked = attendances.length;

  const trend = [];
  const trendFrom = addDays(today, -13);
  const trendRows = await Attendance.find({
    workDate: { $gte: trendFrom, $lte: today },
    ...(deptIds ? { department: { $in: deptIds } } : {}),
  }).select('workDate status').lean();
  const byDate = new Map();
  for (let i = 13; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    byDate.set(date, { date, present: 0, absent: 0, leave: 0 });
  }
  trendRows.forEach((r) => {
    const bucket = byDate.get(r.workDate);
    if (!bucket) return;
    if (['PRESENT', 'LATE', 'HALF_DAY'].includes(r.status)) bucket.present += 1;
    else if (r.status === 'ABSENT') bucket.absent += 1;
    else if (r.status === 'LEAVE') bucket.leave += 1;
  });
  trend.push(...[...byDate.values()]);

  const upcomingHolidays = holidays.map((h) => ({ date: h.date, name: h.name, type: h.type }));

  return {
    today,
    weekStart,
    timezone: settings.timezone,
    headcount,
    activeEmployees,
    departments,
    shifts,
    attendance: {
      date: today,
      marked,
      present,
      absent: tally.ABSENT || 0,
      late: tally.LATE || 0,
      halfDay: tally.HALF_DAY || 0,
      leave: tally.LEAVE || 0,
      weeklyOff: tally.WEEKLY_OFF || 0,
      holiday: tally.HOLIDAY || 0,
      notStarted: tally.NOT_STARTED || 0,
      pendingCorrection: tally.PENDING_CORRECTION || 0,
      attendanceRate: marked ? Math.round((present / marked) * 100) : 0,
      tally,
    },
    pendingLeaves: pendingLeaves.length,
    pendingLeaveDays: pendingLeaves.reduce((s, l) => s + (l.totalDays || 0), 0),
    pendingCorrections: pendingCorrections.length,
    rosters: {
      total: rosters.length,
      published: rosters.filter((r) => r.status === 'PUBLISHED').length,
      draft: rosters.filter((r) => r.status === 'DRAFT').length,
    },
    trend,
    upcomingHolidays,
    generatedAt: new Date(),
  };
}

async function employeeDashboard(actor) {
  const employeeId = actor.employeeId;
  const today = todayStr();
  const month = today.slice(0, 7);
  const from = `${month}-01`;

  const [balances, attendanceRows, roster, holidays, recentAudit] = await Promise.all([
    require('./leave.service').balances(actor, employeeId, Number(today.slice(0, 4))),
    Attendance.find({ employee: employeeId, workDate: { $gte: from, $lte: today } }).lean(),
    Roster.findOne({ department: actor.departmentId, weekStart: mondayOf(today) }).select('status weekStart').lean(),
    Holiday.find({ date: { $gte: today }, isDeleted: false }).sort({ date: 1 }).limit(3).lean(),
    AuditLog.find({ actor: actor.userId }).sort({ at: -1 }).limit(5).select('action entityType at').lean(),
  ]);

  const counts = {};
  Object.values(ATT_STATUS).forEach((s) => { counts[s] = 0; });
  let workedMinutes = 0;
  attendanceRows.forEach((a) => {
    counts[a.status] = (counts[a.status] || 0) + 1;
    workedMinutes += a.workedMinutes || 0;
  });

  return {
    today,
    month,
    balances,
    attendance: { counts, workedMinutes, present: (counts.PRESENT || 0) + (counts.LATE || 0) + (counts.HALF_DAY || 0) },
    roster: roster ? { id: roster._id, weekStart: roster.weekStart, status: roster.status } : null,
    upcomingHolidays: holidays.map((h) => ({ date: h.date, name: h.name })),
    recentActivity: recentAudit,
    daysLeftInMonth: diffDays(today, `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`),
  };
}

/** Per-department rollup used on the admin dashboard. */
async function departmentBreakdown(actor) {
  const today = todayStr();
  const deptIds = await scopeDepartments(actor);
  const filter = deptIds ? { _id: { $in: deptIds } } : {};
  const departments = await Department.find({ ...filter, isDeleted: false }).lean();
  if (!departments.length) return [];

  const ids = departments.map((d) => d._id);
  const [headcounts, todayAtt] = await Promise.all([
    Employee.aggregate([
      { $match: { department: { $in: ids }, status: 'ACTIVE', isDeleted: false } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { workDate: today, department: { $in: ids } } },
      { $group: { _id: { dept: '$department', status: '$status' }, count: { $sum: 1 } } },
    ]),
  ]);

  const headMap = new Map(headcounts.map((h) => [String(h._id), h.count]));
  const attMap = new Map();
  todayAtt.forEach((a) => {
    const key = String(a._id.dept);
    if (!attMap.has(key)) attMap.set(key, {});
    attMap.get(key)[a._id.status] = a.count;
  });

  return departments.map((d) => {
    const tally = attMap.get(String(d._id)) || {};
    const present = (tally.PRESENT || 0) + (tally.LATE || 0) + (tally.HALF_DAY || 0);
    const head = headMap.get(String(d._id)) || 0;
    return {
      id: d._id,
      name: d.name,
      code: d.code,
      headcount: head,
      present,
      absent: tally.ABSENT || 0,
      onLeave: tally.LEAVE || 0,
      coverage: head ? Math.round((present / head) * 100) : 0,
    };
  });
}

module.exports = { overview, employeeDashboard, departmentBreakdown };

