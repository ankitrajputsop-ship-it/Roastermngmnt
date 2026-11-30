/* eslint-disable no-console */
/**
 * Idempotent demo seed. Run with: npm run seed  (from /server)
 * Everything is generated relative to today so the app always looks "live".
 */
require('dotenv').config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const env = require('../config/env');
const {
  User,
  RefreshToken,
  Department,
  Employee,
  Shift,
  Roster,
  RosterEntry,
  RosterVersion,
  Attendance,
  AttendancePunch,
  AttendanceCorrection,
  LeaveType,
  LeaveBalance,
  LeaveApplication,
  Holiday,
  Notification,
  AuditLog,
  OrgSettings,
  Counter,
} = require('../models');
const {
  todayStr,
  addDays,
  mondayOf,
  dayOfWeek,
  localToUtc,
  resolveShiftInstance,
  minutesBetween,
  addMinutes,
  isoWeekLabel,
} = require('../utils/time');
const { getSettings, invalidate } = require('../services/settings.service');
const rosterService = require('../services/roster.service');

const PASSWORD = 'Wms@1234';
const ADMIN_PASSWORD = 'Admin@123';

const DEPARTMENTS = [
  { name: 'Information Technology', code: 'IT', description: 'Platform, product and support engineering' },
  { name: 'Human Resources', code: 'HR', description: 'People operations and compliance' },
  { name: 'Finance', code: 'FIN', description: 'Accounting, payroll and audit' },
  { name: 'Operations', code: 'OPS', description: 'Service delivery and logistics' },
  { name: 'Procurement', code: 'PRC', description: 'Vendor management and purchasing' },
];

const SHIFTS = [
  { name: 'Morning', code: 'A', startTime: '06:00', endTime: '14:00', colour: '#F59E0B', minStaffing: 2, maxStaffing: 8, breakMinutes: 30, graceMinutes: 10 },
  { name: 'Evening', code: 'B', startTime: '14:00', endTime: '22:00', colour: '#3B82F6', minStaffing: 2, maxStaffing: 8, breakMinutes: 30, graceMinutes: 10 },
  { name: 'Night', code: 'C', startTime: '22:00', endTime: '06:00', colour: '#8B5CF6', minStaffing: 1, maxStaffing: 6, breakMinutes: 45, graceMinutes: 15 },
];

const LEAVE_TYPES = [
  { name: 'Casual Leave', code: 'CL', annualAllocation: 12, maxDaysPerRequest: 3, maxConsecutiveDays: 3, minNoticeDays: 1, maxBackdateDays: 0, allowHalfDay: true, colour: '#0EA5E9', balanceTracked: true },
  { name: 'Sick Leave', code: 'SL', annualAllocation: 10, maxDaysPerRequest: 5, maxConsecutiveDays: 5, minNoticeDays: 0, maxBackdateDays: 2, allowHalfDay: true, requiresDocument: false, requiresDocumentAfterDays: 2, colour: '#EF4444', balanceTracked: true },
  { name: 'Earned Leave', code: 'EL', annualAllocation: 15, maxDaysPerRequest: 10, maxConsecutiveDays: 10, minNoticeDays: 3, maxBackdateDays: 0, colour: '#10B981', balanceTracked: true },
  { name: 'Loss of Pay', code: 'LWP', annualAllocation: 0, maxDaysPerRequest: 30, minNoticeDays: 0, maxBackdateDays: 0, isPaid: false, colour: '#94A3B8', balanceTracked: false },
  { name: 'Maternity Leave', code: 'ML', annualAllocation: 84, maxDaysPerRequest: 84, minNoticeDays: 15, colour: '#EC4899', balanceTracked: true, requiresDocument: true },
];

const PEOPLE = {
  IT: [
    ['Aarav', 'Sharma', 'Engineering Manager'],
    ['Diya', 'Patel', 'Senior Software Engineer'],
    ['Kabir', 'Nair', 'Software Engineer'],
    ['Meera', 'Iyer', 'QA Engineer'],
  ],
  HR: [
    ['Ananya', 'Rao', 'HR Manager'],
    ['Rohan', 'Gupta', 'HR Executive'],
    ['Sara', 'Khan', 'Recruiter'],
  ],
  FIN: [
    ['Vikram', 'Menon', 'Finance Manager'],
    ['Neha', 'Bose', 'Accounts Executive'],
    ['Arjun', 'Desai', 'Payroll Analyst'],
  ],
  OPS: [
    ['Priya', 'Reddy', 'Operations Manager'],
    ['Karan', 'Malhotra', 'Shift Supervisor'],
    ['Ishaan', 'Verma', 'Operations Associate'],
    ['Tara', 'Joshi', 'Operations Associate'],
  ],
  PRC: [
    ['Nikhil', 'Chopra', 'Procurement Manager'],
    ['Riya', 'Bhatt', 'Buyer'],
    ['Aditya', 'Kulkarni', 'Vendor Coordinator'],
  ],
};

const FIRST_NAMES_ADMIN = ['Sanjay', 'Meghna'];

async function wipe() {
  await Promise.all([
    User.deleteMany({}), RefreshToken.deleteMany({}), Department.deleteMany({}), Employee.deleteMany({}),
    Shift.deleteMany({}), Roster.deleteMany({}), RosterEntry.deleteMany({}), RosterVersion.deleteMany({}),
    Attendance.deleteMany({}), AttendancePunch.deleteMany({}), AttendanceCorrection.deleteMany({}),
    LeaveType.deleteMany({}), LeaveBalance.deleteMany({}), LeaveApplication.deleteMany({}),
    Holiday.deleteMany({}), Notification.deleteMany({}), AuditLog.deleteMany({}), OrgSettings.deleteMany({}),
    Counter.deleteMany({}),
  ]);
}

function emailFor(first, last) {
  return `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;
}

async function createPerson({ firstName, lastName, deptId, designation, role, reportingManagerId, defaultShiftId, index, year }) {
  const employeeCode = `EMP-${String(index).padStart(4, '0')}`;
  const employee = await Employee.create({
    employeeCode,
    firstName,
    lastName,
    email: emailFor(firstName, lastName),
    phone: `9${String(800000000 + index * 137).slice(0, 9)}`,
    department: deptId,
    designation,
    role,
    reportingManager: reportingManagerId,
    defaultShift: defaultShiftId,
    weeklyOffDays: [0, 6],
    joinDate: localToUtc(addDays(todayStr(), -420 - index * 3), '09:00'),
    status: 'ACTIVE',
  });

  await User.create({
    email: employee.email,
    passwordHash: await bcrypt.hash(role === 'ADMIN' ? ADMIN_PASSWORD : PASSWORD, 10),
    role,
    employee: employee._id,
    department: deptId,
    isActive: true,
    mustChangePassword: false,
  });

  const types = await LeaveType.find({ status: 'ACTIVE', isDeleted: false, balanceTracked: true }).lean();
  await LeaveBalance.insertMany(types.map((t) => ({
    employee: employee._id,
    leaveType: t._id,
    year,
    allocated: t.annualAllocation,
    carriedForward: t.code === 'EL' ? 3 : 0,
    used: 0,
    pending: 0,
  })));

  return employee;
}

async function main() {
  console.log('· connecting', env.mongoUri);
  await mongoose.connect(env.mongoUri);
  console.log('· clearing existing demo data');
  await wipe();

  const settings = await OrgSettings.create({ _id: 'singleton' });
  invalidate();
  void settings;
  void getSettings;

  const today = todayStr();
  const year = Number(today.slice(0, 4));

  console.log('· shifts');
  const shifts = [];
  for (const s of SHIFTS) {
    // eslint-disable-next-line no-await-in-loop
    shifts.push(await Shift.create({ ...s, crossesMidnight: s.endTime <= s.startTime, status: 'ACTIVE' }));
  }

  console.log('· leave types');
  const leaveTypes = [];
  for (const t of LEAVE_TYPES) {
    // eslint-disable-next-line no-await-in-loop
    leaveTypes.push(await LeaveType.create({ ...t, status: 'ACTIVE', excludeHolidays: true, excludeWeeklyOffs: true }));
  }

  console.log('· departments');
  const departments = [];
  for (const d of DEPARTMENTS) {
    // eslint-disable-next-line no-await-in-loop
    departments.push(await Department.create({ ...d, status: 'ACTIVE' }));
  }

  console.log('· holidays');
  const holidayDefs = [
    [`${year}-01-01`, 'New Year'],
    [`${year}-01-26`, 'Republic Day'],
    [`${year}-03-08`, 'Holi'],
    [`${year}-05-01`, 'Labour Day'],
    [`${year}-08-15`, 'Independence Day'],
    [`${year}-10-02`, 'Gandhi Jayanti'],
    [`${year}-11-01`, 'Diwali'],
    [`${year}-12-25`, 'Christmas'],
    [addDays(today, 12), 'Founders Day'],
  ];
  for (const [date, name] of holidayDefs) {
    // eslint-disable-next-line no-await-in-loop
    await Holiday.create({
      name,
      date,
      dateObj: localToUtc(date, '00:00'),
      year: Number(date.slice(0, 4)),
      type: 'PUBLIC',
      isPaid: true,
    });
  }

  console.log('· admin account');
  let index = 1;
  const admin = await createPerson({
    firstName: FIRST_NAMES_ADMIN[0],
    lastName: 'Mehta',
    deptId: departments[1]._id,
    designation: 'Head of People Operations',
    role: 'ADMIN',
    defaultShiftId: shifts[0]._id,
    index: index++,
    year,
  });
  const adminUser = await User.findOne({ employee: admin._id });

  console.log('· managers and employees');
  const managers = {};
  const crew = {};
  for (const dept of departments) {
    const rows = PEOPLE[dept.code];
    const mgr = await createPerson({
      firstName: rows[0][0],
      lastName: rows[0][1],
      deptId: dept._id,
      designation: rows[0][2],
      role: 'MANAGER',
      defaultShiftId: shifts[0]._id,
      index: index++,
      year,
    });
    managers[dept.code] = mgr;
    await Department.updateOne({ _id: dept._id }, { $set: { manager: mgr._id, head: mgr._id } });

    crew[dept.code] = [];
    for (const [first, last, designation] of rows.slice(1)) {
      const emp = await createPerson({
        firstName: first,
        lastName: last,
        deptId: dept._id,
        designation,
        role: 'EMPLOYEE',
        reportingManagerId: mgr._id,
        defaultShiftId: shifts[0]._id,
        index: index++,
        year,
      });
      crew[dept.code].push(emp);
    }
    await Employee.updateOne({ _id: mgr._id }, { $set: { reportingManager: admin._id } });
  }

  console.log('· rosters (previous, current, next week)');
  const thisMonday = mondayOf(today);
  const weeks = [addDays(thisMonday, -7), thisMonday, addDays(thisMonday, 7)];
  const publishedRosters = [];
  for (const weekStart of weeks) {
    for (const dept of departments) {
      // eslint-disable-next-line no-await-in-loop
      const generated = await rosterService.generate(
        { userId: adminUser._id, role: 'ADMIN' },
        { departmentId: dept._id, weekStart, mode: 'ROTATION' },
        { userId: adminUser._id, role: 'ADMIN' }
      );
      if (weekStart !== addDays(thisMonday, 7)) {
        // eslint-disable-next-line no-await-in-loop
        const published = await rosterService.publish(
          { userId: adminUser._id, role: 'ADMIN' },
          generated.roster.id,
          { version: generated.roster.version },
          { userId: adminUser._id, role: 'ADMIN' }
        );
        publishedRosters.push(published.roster.id);
      }
    }
  }

  console.log('· leave applications');
  const allEmployees = await Employee.find({ isDeleted: false }).lean();
  const byCode = new Map(allEmployees.map((e) => [e.employeeCode, e]));
  const cl = leaveTypes.find((t) => t.code === 'CL');
  const sl = leaveTypes.find((t) => t.code === 'SL');
  const el = leaveTypes.find((t) => t.code === 'EL');

  const approvedLeaves = [
    { code: 'EMP-0006', type: sl, from: addDays(today, -3), to: addDays(today, -3), status: 'APPROVED', reason: 'Fever and body ache, advised rest by the doctor.' },
    { code: 'EMP-0011', type: el, from: addDays(today, 4), to: addDays(today, 5), status: 'APPROVED', reason: 'Family function out of town, travel already booked.' },
    { code: 'EMP-0003', type: cl, from: addDays(today, -6), to: addDays(today, -5), status: 'APPROVED', reason: 'Personal errands that could not be scheduled on a weekend.' },
  ];
  const pendingManager = [
    { code: 'EMP-0009', type: cl, from: addDays(today, 2), to: addDays(today, 2), status: 'PENDING_MANAGER', reason: 'Need a day off for a medical appointment.' },
    { code: 'EMP-0014', type: cl, from: addDays(today, 3), to: addDays(today, 4), status: 'PENDING_MANAGER', reason: 'Attending a cousin wedding out of station.' },
  ];
  const pendingAdmin = [
    { code: 'EMP-0004', type: el, from: addDays(today, 6), to: addDays(today, 8), status: 'PENDING_ADMIN', reason: 'Annual family vacation, tickets are confirmed.' },
  ];

  let leaveSeq = 0;
  const leaveRefs = [];
  for (const set of [approvedLeaves, pendingManager, pendingAdmin]) {
    for (const item of set) {
      const emp = byCode.get(item.code);
      if (!emp) continue;
      const mgr = emp.reportingManager ? await Employee.findById(emp.reportingManager).lean() : null;
      leaveSeq += 1;
      const totalDays = 0.5;
      void totalDays;
      const days = (() => {
        let n = 0;
        for (let d = item.from; d <= item.to; d = addDays(d, 1)) {
          if ([0, 6].includes(dayOfWeek(d))) continue;
          n += 1;
        }
        return Math.max(n, 1);
      })();

      const steps = [
        { step: 1, approverRole: 'MANAGER', approver: mgr?._id, decision: item.status === 'APPROVED' || item.status === 'PENDING_ADMIN' ? 'APPROVED' : 'PENDING', decidedAt: item.status === 'PENDING_MANAGER' ? null : new Date(), comment: item.status === 'PENDING_MANAGER' ? null : 'Approved, please hand over pending work.' },
        { step: 2, approverRole: 'ADMIN', approver: null, decision: item.status === 'APPROVED' ? 'APPROVED' : 'PENDING', decidedAt: item.status === 'APPROVED' ? new Date() : null, comment: item.status === 'APPROVED' ? 'Noted.' : null },
      ];

      // eslint-disable-next-line no-await-in-loop
      const app = await LeaveApplication.create({
        applicationNo: `LV-${year}-${String(leaveSeq).padStart(4, '0')}`,
        employee: emp._id,
        department: emp.department,
        leaveType: item.type._id,
        fromDate: item.from,
        toDate: item.to,
        fromDateObj: localToUtc(item.from, '00:00'),
        toDateObj: localToUtc(item.to, '00:00'),
        totalDays: days,
        reason: item.reason,
        status: item.status,
        currentStep: item.status === 'PENDING_MANAGER' ? 0 : 1,
        approvalSteps: steps,
        balanceReserved: days,
        balanceCommittedAt: item.status === 'APPROVED' ? new Date() : null,
        attendanceBackfilledAt: item.status === 'APPROVED' ? new Date() : null,
      });

      const balance = await LeaveBalance.findOne({ employee: emp._id, leaveType: item.type._id, year });
      if (balance) {
        if (item.status === 'APPROVED') {
          // eslint-disable-next-line no-await-in-loop
          await LeaveBalance.updateOne({ _id: balance._id }, { $inc: { used: days } });
        } else {
          // eslint-disable-next-line no-await-in-loop
          await LeaveBalance.updateOne({ _id: balance._id }, { $inc: { pending: days } });
        }
      }
      leaveRefs.push({ app, emp, from: item.from, to: item.to, status: item.status });
    }
  }

  const leaveDays = new Set();
  leaveRefs.filter((l) => l.status === 'APPROVED').forEach((l) => {
    for (let d = l.from; d <= l.to; d = addDays(d, 1)) leaveDays.add(`${String(l.emp._id)}|${d}`);
  });

  console.log('· attendance history (last 28 days)');
  const holidayRows = await Holiday.find({ isDeleted: false }).lean();
  const holidayByDate = new Map(holidayRows.map((h) => [h.date, h]));
  const entries = await RosterEntry.find({ roster: { $in: publishedRosters } }).populate('shift').lean();
  const entryMap = new Map(entries.map((e) => [`${String(e.employee)}|${e.date}`, e]));

  let punchCount = 0;
  let attCount = 0;
  for (let back = 28; back >= 0; back -= 1) {
    const date = addDays(today, -back);
    for (const emp of allEmployees) {
      const key = `${String(emp._id)}|${date}`;
      const onLeave = leaveDays.has(key);
      const entry = entryMap.get(key);
      const holiday = holidayByDate.get(date);
      const dow = dayOfWeek(date);

      let shift = entry?.shift || null;
      let offType = null;
      if (entry && entry.type !== 'SHIFT') offType = entry.type;
      if (!entry) {
        if ((emp.weeklyOffDays || [0, 6]).includes(dow)) offType = 'OFF';
      }

      if (holiday) {
        // eslint-disable-next-line no-await-in-loop
        await Attendance.create({
          employee: emp._id,
          department: emp.department,
          workDate: date,
          dateObj: localToUtc(date, '00:00'),
          shift: shift?._id || null,
          shiftSource: shift ? 'ROSTER' : 'NONE',
          status: 'HOLIDAY',
        });
        attCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }
      if (onLeave) {
        // eslint-disable-next-line no-await-in-loop
        await Attendance.create({
          employee: emp._id,
          department: emp.department,
          workDate: date,
          dateObj: localToUtc(date, '00:00'),
          shift: shift?._id || null,
          shiftSource: shift ? 'ROSTER' : 'NONE',
          status: 'LEAVE',
        });
        attCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }
      if (offType === 'OFF' || (!shift && (emp.weeklyOffDays || [0, 6]).includes(dow))) {
        // eslint-disable-next-line no-await-in-loop
        await Attendance.create({
          employee: emp._id,
          department: emp.department,
          workDate: date,
          dateObj: localToUtc(date, '00:00'),
          status: 'WEEKLY_OFF',
        });
        attCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }
      if (!shift) shift = shifts[0];

      // Deterministic pseudo-random so reruns look identical.
      const seed = (emp.employeeCode.charCodeAt(5) * 31 + back * 17 + date.charCodeAt(9) * 7) % 100;
      if (seed < 6) {
        // Absent day
        // eslint-disable-next-line no-await-in-loop
        await Attendance.create({
          employee: emp._id,
          department: emp.department,
          workDate: date,
          dateObj: localToUtc(date, '00:00'),
          shift: shift._id,
          shiftSource: 'ROSTER',
          scheduledStart: resolveShiftInstance(shift, date).startAt,
          scheduledEnd: resolveShiftInstance(shift, date).endAt,
          scheduledPaidMinutes: shift.breakMinutes ? 480 - shift.breakMinutes : 480,
          status: 'ABSENT',
        });
        attCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }

      const inst = resolveShiftInstance(shift, date);
      const lateMinutes = seed % 11 === 0 ? 12 + (seed % 20) : 0;
      const inAt = addMinutes(inst.startAt, lateMinutes);
      const plannedOutAt = addMinutes(inst.endAt, seed % 7 === 0 ? 25 : 2);
      const paid = minutesBetween(inst.startAt, inst.endAt) - (shift.breakMinutes || 0);
      const now = new Date();
      const base = {
        employee: emp._id,
        department: emp.department,
        workDate: date,
        dateObj: localToUtc(date, '00:00'),
        shift: shift._id,
        shiftSource: 'ROSTER',
        rosterEntry: entry?._id || null,
        scheduledStart: inst.startAt,
        scheduledEnd: inst.endAt,
        scheduledPaidMinutes: paid,
      };

      // Today is still in progress: never seed punches that lie in the future.
      if (back === 0 && now < inAt) {
        // eslint-disable-next-line no-await-in-loop
        await Attendance.create({ ...base, status: 'NOT_STARTED' });
        attCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }
      if (back === 0 && now < plannedOutAt) {
        // eslint-disable-next-line no-await-in-loop
        const att = await Attendance.create({
          ...base,
          sessions: [{ inAt, outAt: null, closed: false, autoClosed: false, source: 'WEB' }],
          firstInAt: inAt,
          workedMinutes: minutesBetween(inAt, now),
          breakMinutes: 0,
          lateMinutes,
          status: lateMinutes > 0 ? 'LATE' : 'PRESENT',
          computedAt: now,
        });
        attCount += 1;
        // eslint-disable-next-line no-await-in-loop
        await AttendancePunch.create({
          employee: emp._id, attendance: att._id, workDate: date, type: 'IN', at: inAt, source: 'WEB', sessionIndex: 0,
        });
        punchCount += 1;
        // eslint-disable-next-line no-continue
        continue;
      }

      const outAt = plannedOutAt;
      const gross = minutesBetween(inAt, outAt);
      const worked = Math.max(0, gross - (shift.breakMinutes || 0));
      const halfDay = worked < paid * 0.5;

      // eslint-disable-next-line no-await-in-loop
      const att = await Attendance.create({
        ...base,
        sessions: [{ inAt, outAt, closed: true, autoClosed: false, source: 'WEB' }],
        firstInAt: inAt,
        lastOutAt: outAt,
        workedMinutes: worked,
        breakMinutes: shift.breakMinutes || 0,
        lateMinutes,
        earlyMinutes: 0,
        overtimeMinutes: Math.max(0, worked - paid - 15),
        status: halfDay ? 'HALF_DAY' : lateMinutes > 0 ? 'LATE' : 'PRESENT',
        computedAt: new Date(),
      });
      attCount += 1;

      // eslint-disable-next-line no-await-in-loop
      await AttendancePunch.insertMany([
        { employee: emp._id, attendance: att._id, workDate: date, type: 'IN', at: inAt, source: 'WEB', sessionIndex: 0 },
        { employee: emp._id, attendance: att._id, workDate: date, type: 'OUT', at: outAt, source: 'WEB', sessionIndex: 0 },
      ]);
      punchCount += 2;
    }
  }

  console.log('· pending correction');
  const correctionEmp = byCode.get('EMP-0002');
  if (correctionEmp) {
    const targetDate = addDays(today, -2);
    const att = await Attendance.findOne({ employee: correctionEmp._id, workDate: targetDate });
    if (att) {
      await AttendanceCorrection.create({
        employee: correctionEmp._id,
        department: correctionEmp.department,
        attendance: att._id,
        workDate: targetDate,
        type: 'MISSING_PUNCH_OUT',
        originalValues: { firstInAt: att.firstInAt, lastOutAt: att.lastOutAt },
        requestedOutAt: att.firstInAt ? addMinutes(att.firstInAt, 8 * 60) : null,
        reason: 'I forgot to punch out — I left the office at the usual time.',
        status: 'PENDING_MANAGER',
        currentStep: 0,
        approvalSteps: [{
          step: 1,
          approverRole: 'MANAGER',
          approver: correctionEmp.reportingManager,
          decision: 'PENDING',
          assignedAt: new Date(),
        }],
      });
      await Attendance.updateOne({ _id: att._id }, { $set: { hasCorrection: true } });
    }
  }

  console.log('· notifications');
  const notifications = [];
  const pushNotif = (userId, role, department, type, title, body, url, key, priority = 'NORMAL') => {
    notifications.push({
      recipient: userId,
      recipientRole: role,
      department,
      type,
      title,
      body,
      actionUrl: url,
      priority,
      idempotencyKey: key,
    });
  };

  const managerUsers = await User.find({ role: 'MANAGER', isActive: true }).populate('employee', 'firstName lastName').lean();
  const adminUsers = await User.find({ role: 'ADMIN', isActive: true }).lean();

  for (const l of leaveRefs.filter((x) => x.status === 'PENDING_MANAGER')) {
    const mgrUser = managerUsers.find((u) => String(u.employee?._id) === String(l.emp.reportingManager));
    if (mgrUser) {
      pushNotif(mgrUser._id, 'MANAGER', l.emp.department, 'LEAVE_REQUESTED', 'Leave request awaiting your approval',
        `${l.emp.firstName} ${l.emp.lastName} requested leave from ${l.from}.`, '/team/leave', `seed:leave:mgr:${l.app._id}`, 'HIGH');
    }
  }
  for (const l of leaveRefs.filter((x) => x.status === 'PENDING_ADMIN')) {
    adminUsers.forEach((u) => {
      pushNotif(u._id, 'ADMIN', l.emp.department, 'LEAVE_APPROVED_MANAGER', 'Leave request escalated to you',
        `${l.emp.firstName} ${l.emp.lastName}'s leave from ${l.from} needs final approval.`, '/admin/leave', `seed:leave:admin:${l.app._id}:${u._id}`, 'HIGH');
    });
  }
  if (correctionEmp) {
    const mgrUser = managerUsers.find((u) => String(u.employee?._id) === String(correctionEmp.reportingManager));
    if (mgrUser) {
      pushNotif(mgrUser._id, 'MANAGER', correctionEmp.department, 'CORRECTION_REQUESTED', 'Attendance correction awaiting you',
        `${correctionEmp.firstName} ${correctionEmp.lastName} forgot to punch out.`, '/team/attendance', `seed:correction:${correctionEmp._id}`, 'NORMAL');
    }
  }
  const crewUsers = await User.find({ role: 'EMPLOYEE', isActive: true }).limit(4).lean();
  crewUsers.forEach((u, i) => {
    pushNotif(u._id, 'EMPLOYEE', u.department, 'ROSTER_PUBLISHED', 'Your roster is published',
      `Next week's roster is live. Check your shift pattern.`, '/my-roster', `seed:roster:${u._id}:${i}`, 'NORMAL');
  });
  if (notifications.length) await Notification.insertMany(notifications, { ordered: false });

  console.log('· audit trail');
  await AuditLog.insertMany([
    { actor: adminUser._id, actorRole: 'ADMIN', action: 'DEPARTMENT_CREATED', entityType: 'DEPARTMENT', entityId: departments[0]._id, after: { name: departments[0].name } },
    { actor: adminUser._id, actorRole: 'ADMIN', action: 'SHIFT_CREATED', entityType: 'SHIFT', entityId: shifts[0]._id, after: { code: 'A' } },
    { actor: adminUser._id, actorRole: 'ADMIN', action: 'ROSTER_PUBLISHED', entityType: 'ROSTER', entityId: publishedRosters[0] || undefined, after: { weekStart: thisMonday } },
  ]);

  await Counter.create({ _id: `leave:${year}`, seq: leaveSeq });
  await Counter.create({ _id: 'employeeCode', seq: index - 1 });

  const tally = {
    departments: departments.length,
    shifts: shifts.length,
    employees: allEmployees.length + 1,
    leaves: leaveRefs.length,
    attendance: attCount,
    punches: punchCount,
    notifications: notifications.length,
  };

  console.log('\n  Seed complete');
  console.table(tally);
  console.log('\n  Sign in with:');
  console.log(`    Admin    ${admin.email} / ${ADMIN_PASSWORD}`);
  console.log(`    Manager  ${managers.IT.email} / ${PASSWORD}`);
  console.log(`    Employee ${crew.IT[0].email} / ${PASSWORD}`);
  console.log('');

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('[seed] failed:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

