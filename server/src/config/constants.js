const ROLES = { ADMIN: 'ADMIN', MANAGER: 'MANAGER', EMPLOYEE: 'EMPLOYEE' };

const SCOPE = { GLOBAL: 'GLOBAL', DEPARTMENT: 'DEPARTMENT', SELF: 'SELF' };

const ATT_STATUS = {
  NOT_STARTED: 'NOT_STARTED',
  PRESENT: 'PRESENT',
  LATE: 'LATE',
  HALF_DAY: 'HALF_DAY',
  ABSENT: 'ABSENT',
  WEEKLY_OFF: 'WEEKLY_OFF',
  HOLIDAY: 'HOLIDAY',
  LEAVE: 'LEAVE',
  PENDING_CORRECTION: 'PENDING_CORRECTION',
};

const LEAVE_STATUS = {
  PENDING_MANAGER: 'PENDING_MANAGER',
  REJECTED_MANAGER: 'REJECTED_MANAGER',
  PENDING_ADMIN: 'PENDING_ADMIN',
  APPROVED: 'APPROVED',
  REJECTED_ADMIN: 'REJECTED_ADMIN',
  CANCELLED: 'CANCELLED',
};

const ROSTER_STATUS = { DRAFT: 'DRAFT', PUBLISHED: 'PUBLISHED', ARCHIVED: 'ARCHIVED' };

const ROSTER_ENTRY_TYPE = { SHIFT: 'SHIFT', OFF: 'OFF', HOLIDAY: 'HOLIDAY' };

const CORRECTION_STATUS = {
  PENDING_MANAGER: 'PENDING_MANAGER',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
};

const CONFLICT = {
  SHIFT_OVERLAP: 'SHIFT_OVERLAP',
  INSUFFICIENT_REST: 'INSUFFICIENT_REST',
  EMPLOYEE_ON_LEAVE: 'EMPLOYEE_ON_LEAVE',
  EMPLOYEE_INACTIVE: 'EMPLOYEE_INACTIVE',
  SHIFT_INACTIVE: 'SHIFT_INACTIVE',
  UNDER_STAFFED: 'UNDER_STAFFED',
  OVER_STAFFED: 'OVER_STAFFED',
  HOLIDAY_OVER_ASSIGNED: 'HOLIDAY_OVER_ASSIGNED',
  UNASSIGNED_EMPLOYEE: 'UNASSIGNED_EMPLOYEE',
};

const SEVERITY = { ERROR: 'error', WARNING: 'warning' };

/** role -> permission codes (mirrors docs/02-roles-and-permissions.md) */
const ROLE_PERMISSIONS = {
  ADMIN: ['*'],
  MANAGER: [
    'department.read',
    'employee.read.team',
    'employee.read.self',
    'employee.updateSelf',
    'shift.read',
    'roster.read.team',
    'roster.read.self',
    'attendance.punch',
    'attendance.read.self',
    'attendance.read.team',
    'attendance.correct.request',
    'attendance.correct.decide',
    'leave.apply',
    'leave.read.self',
    'leave.read.team',
    'leave.decideManager',
    'leave.cancel',
    'holiday.read',
    'notification.read.self',
    'report.read.team',
    'report.export',
    'audit.read.team',
  ],
  EMPLOYEE: [
    'department.read',
    'employee.read.self',
    'employee.updateSelf',
    'roster.read.self',
    'attendance.punch',
    'attendance.read.self',
    'attendance.correct.request',
    'leave.apply',
    'leave.read.self',
    'leave.cancel',
    'holiday.read',
    'notification.read.self',
  ],
};

function permissionsFor(role) {
  return ROLE_PERMISSIONS[role] || [];
}

function can(role, code) {
  const list = permissionsFor(role);
  return list.includes('*') || list.includes(code);
}

module.exports = {
  ROLES,
  SCOPE,
  ATT_STATUS,
  LEAVE_STATUS,
  ROSTER_STATUS,
  ROSTER_ENTRY_TYPE,
  CORRECTION_STATUS,
  CONFLICT,
  SEVERITY,
  ROLE_PERMISSIONS,
  permissionsFor,
  can,
};
