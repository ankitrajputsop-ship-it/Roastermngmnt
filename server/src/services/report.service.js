const ExcelJS = require('exceljs');
const { Attendance, LeaveApplication, Employee, RosterEntry } = require('../models');
const { SCOPE } = require('../config/constants');
const { todayStr, addDays, mondayOf, diffDays, formatTime } = require('../utils/time');
const { managedDepartmentIds } = require('./guards');
const { getSettings } = require('./settings.service');
const { BusinessRuleError } = require('../utils/errors');

async function scopeFilter(actor, departmentId) {
  if (actor.scope === SCOPE.GLOBAL) return departmentId ? { department: departmentId } : {};
  if (actor.scope === SCOPE.SELF) return null; // caller handles
  const ids = await managedDepartmentIds(actor);
  return { department: { $in: ids } };
}

function guardRange(from, to) {
  if (diffDays(from, to) < 0) throw new BusinessRuleError('INVALID_RANGE', 'The end date must be after the start date');
  if (diffDays(from, to) > 366) throw new BusinessRuleError('RANGE_TOO_LARGE', 'Please limit reports to 366 days');
}

/* ---------------------------------------------------------------- attendance */

const ATTENDANCE_COLUMNS = [
  { header: 'Employee Code', key: 'employeeCode', width: 16 },
  { header: 'Employee', key: 'employeeName', width: 26 },
  { header: 'Department', key: 'department', width: 18 },
  { header: 'Work Date', key: 'workDate', width: 13 },
  { header: 'Shift', key: 'shift', width: 10 },
  { header: 'Status', key: 'status', width: 18 },
  { header: 'First In', key: 'firstIn', width: 12 },
  { header: 'Last Out', key: 'lastOut', width: 12 },
  { header: 'Worked (mins)', key: 'workedMinutes', width: 14 },
  { header: 'Late (mins)', key: 'lateMinutes', width: 12 },
  { header: 'Overtime (mins)', key: 'overtimeMinutes', width: 15 },
];

async function attendanceReport(actor, { from, to, departmentId, employeeId } = {}) {
  const toDate = to || todayStr();
  const fromDate = from || addDays(toDate, -30);
  guardRange(fromDate, toDate);
  const settings = await getSettings();

  const filter = { workDate: { $gte: fromDate, $lte: toDate } };
  if (employeeId) {
    filter.employee = employeeId;
  } else {
    const scope = await scopeFilter(actor, departmentId);
    if (scope) Object.assign(filter, scope);
    else filter.employee = actor.employeeId;
  }

  const rows = await Attendance.find(filter)
    .populate('employee', 'employeeCode firstName lastName')
    .populate('department', 'name')
    .populate('shift', 'code')
    .sort({ workDate: 1 })
    .limit(settings.exportMaxRows || 50000)
    .lean();

  const data = rows.map((r) => ({
    employeeCode: r.employee?.employeeCode || '',
    employeeName: r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '',
    department: r.department?.name || '',
    workDate: r.workDate,
    shift: r.shift?.code || '',
    status: r.status,
    firstIn: formatTime(r.firstInAt) || '',
    lastOut: formatTime(r.lastOutAt) || '',
    workedMinutes: r.workedMinutes || 0,
    lateMinutes: r.lateMinutes || 0,
    overtimeMinutes: r.overtimeMinutes || 0,
  }));

  return {
    title: 'Attendance Report',
    subtitle: `${fromDate} to ${toDate}`,
    columns: ATTENDANCE_COLUMNS,
    rows: data,
    totals: {
      records: data.length,
      workedMinutes: data.reduce((s, r) => s + r.workedMinutes, 0),
      lateMinutes: data.reduce((s, r) => s + r.lateMinutes, 0),
      overtimeMinutes: data.reduce((s, r) => s + r.overtimeMinutes, 0),
    },
  };
}

/* --------------------------------------------------------------------- leave */

const LEAVE_COLUMNS = [
  { header: 'Application No', key: 'applicationNo', width: 18 },
  { header: 'Employee Code', key: 'employeeCode', width: 16 },
  { header: 'Employee', key: 'employeeName', width: 26 },
  { header: 'Department', key: 'department', width: 18 },
  { header: 'Leave Type', key: 'leaveType', width: 18 },
  { header: 'From', key: 'fromDate', width: 13 },
  { header: 'To', key: 'toDate', width: 13 },
  { header: 'Days', key: 'totalDays', width: 8 },
  { header: 'Status', key: 'status', width: 18 },
  { header: 'Applied On', key: 'createdAt', width: 20 },
];

async function leaveReport(actor, { from, to, departmentId, status } = {}) {
  const toDate = to || todayStr();
  const fromDate = from || `${toDate.slice(0, 4)}-01-01`;
  guardRange(fromDate, toDate);

  const filter = { fromDate: { $lte: toDate }, toDate: { $gte: fromDate } };
  if (status) filter.status = status;
  const scope = await scopeFilter(actor, departmentId);
  if (scope) Object.assign(filter, scope);
  else filter.employee = actor.employeeId;

  const rows = await LeaveApplication.find(filter)
    .populate('employee', 'employeeCode firstName lastName')
    .populate('department', 'name')
    .populate('leaveType', 'name')
    .sort({ fromDate: 1 })
    .lean();

  const data = rows.map((r) => ({
    applicationNo: r.applicationNo,
    employeeCode: r.employee?.employeeCode || '',
    employeeName: r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '',
    department: r.department?.name || '',
    leaveType: r.leaveType?.name || '',
    fromDate: r.fromDate,
    toDate: r.toDate,
    totalDays: r.totalDays,
    status: r.status,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 16).replace('T', ' ') : '',
  }));

  return {
    title: 'Leave Report',
    subtitle: `${fromDate} to ${toDate}`,
    columns: LEAVE_COLUMNS,
    rows: data,
    totals: { records: data.length, days: data.reduce((s, r) => s + (r.totalDays || 0), 0) },
  };
}

/* -------------------------------------------------------------------- roster */

const ROSTER_COLUMNS = [
  { header: 'Employee Code', key: 'employeeCode', width: 16 },
  { header: 'Employee', key: 'employeeName', width: 26 },
  { header: 'Date', key: 'date', width: 13 },
  { header: 'Day', key: 'day', width: 6 },
  { header: 'Type', key: 'type', width: 10 },
  { header: 'Shift', key: 'shift', width: 10 },
  { header: 'Start', key: 'start', width: 10 },
  { header: 'End', key: 'end', width: 10 },
];

async function rosterReport(actor, { weekStart, departmentId } = {}) {
  const start = mondayOf(weekStart || todayStr());
  const end = addDays(start, 6);
  const filter = { date: { $gte: start, $lte: end } };
  const scope = await scopeFilter(actor, departmentId);
  if (scope) Object.assign(filter, scope);
  else filter.employee = actor.employeeId;

  const rows = await RosterEntry.find(filter)
    .populate('employee', 'employeeCode firstName lastName')
    .populate('shift', 'code startTime endTime')
    .sort({ date: 1 })
    .lean();

  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const data = rows.map((r) => ({
    employeeCode: r.employee?.employeeCode || '',
    employeeName: r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '',
    date: r.date,
    day: dayLabels[new Date(`${r.date}T00:00:00Z`).getUTCDay()],
    type: r.type,
    shift: r.shift?.code || '',
    start: r.shift?.startTime || '',
    end: r.shift?.endTime || '',
  }));

  return {
    title: 'Roster',
    subtitle: `${start} to ${end}`,
    columns: ROSTER_COLUMNS,
    rows: data,
    totals: { records: data.length, shifts: data.filter((r) => r.type === 'SHIFT').length },
  };
}

/* ------------------------------------------------------------------ headcount */

const HEADCOUNT_COLUMNS = [
  { header: 'Employee Code', key: 'employeeCode', width: 16 },
  { header: 'Employee', key: 'employeeName', width: 26 },
  { header: 'Department', key: 'department', width: 18 },
  { header: 'Designation', key: 'designation', width: 22 },
  { header: 'Role', key: 'role', width: 12 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Join Date', key: 'joinDate', width: 13 },
];

async function headcountReport(actor, { departmentId } = {}) {
  const filter = { isDeleted: false };
  const scope = await scopeFilter(actor, departmentId);
  if (scope) Object.assign(filter, scope);

  const rows = await Employee.find(filter)
    .populate('department', 'name')
    .sort({ employeeCode: 1 })
    .lean();

  const data = rows.map((e) => ({
    employeeCode: e.employeeCode,
    employeeName: `${e.firstName} ${e.lastName}`,
    department: e.department?.name || '',
    designation: e.designation,
    role: e.role,
    status: e.status,
    joinDate: e.joinDate ? new Date(e.joinDate).toISOString().slice(0, 10) : '',
  }));

  return {
    title: 'Employee Directory',
    subtitle: `${data.length} employees`,
    columns: HEADCOUNT_COLUMNS,
    rows: data,
    totals: { records: data.length, active: data.filter((r) => r.status === 'ACTIVE').length },
  };
}

/* -------------------------------------------------------------------- output */

function toCsv({ columns, rows }) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.header)).join(',')];
  rows.forEach((row) => lines.push(columns.map((c) => esc(row[c.key])).join(',')));
  return `\uFEFF${lines.join('\r\n')}`;
}

async function toXlsx({ title, columns, rows, subtitle }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Shift & Attendance Manager';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(title.slice(0, 30) || 'Report');

  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 16 }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  sheet.getRow(1).alignment = { vertical: 'middle' };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  rows.forEach((r) => sheet.addRow(r));
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  if (subtitle) {
    sheet.headerFooter.oddFooter = `&L${subtitle}&RPage &P of &N`;
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function fileName(title, ext) {
  const stamp = todayStr();
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}.${ext}`;
}

module.exports = {
  attendanceReport,
  leaveReport,
  rosterReport,
  headcountReport,
  toCsv,
  toXlsx,
  fileName,
};

