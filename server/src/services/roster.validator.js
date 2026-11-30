const { CONFLICT, SEVERITY } = require('../config/constants');
const { resolveShiftInstance, minutesBetween } = require('../utils/time');

/**
 * Pure roster validation (MR-19, MR-20, MR-31).
 * Overlap / rest / leave are ERRORS and block publish.
 * Under-staffing / unassigned are WARNINGS only.
 */
function validateRoster({ entries, employees, shiftMap, holidays, leaves, settings, dates }) {
  const issues = [];
  const byCell = new Map(); // "employeeId|date" -> [conflict]
  const restLimit = (settings?.minRestHours ?? 11) * 60;

  const push = (issue) => {
    issues.push(issue);
    if (issue.employeeId && issue.date) {
      const key = `${issue.employeeId}|${issue.date}`;
      if (!byCell.has(key)) byCell.set(key, []);
      byCell.get(key).push({ code: issue.code, message: issue.message, severity: issue.severity, date: issue.date });
    }
  };

  const employeeMap = new Map(employees.map((e) => [String(e._id), e]));
  const byEmployee = new Map();
  for (const en of entries) {
    const k = String(en.employee);
    if (!byEmployee.has(k)) byEmployee.set(k, []);
    byEmployee.get(k).push(en);
  }

  for (const [empId, list] of byEmployee) {
    const emp = employeeMap.get(empId);

    if (emp && emp.status !== 'ACTIVE') {
      for (const en of list) {
        push({
          code: CONFLICT.EMPLOYEE_INACTIVE,
          severity: SEVERITY.ERROR,
          date: en.date,
          employeeId: empId,
          message: `${emp.firstName} ${emp.lastName} is not an active employee`,
        });
      }
    }

    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));

    for (let i = 0; i < sorted.length; i += 1) {
      const en = sorted[i];
      const shift = en.shift ? shiftMap.get(String(en.shift)) : null;

      if (en.type === 'SHIFT' && !shift) {
        push({
          code: CONFLICT.SHIFT_INACTIVE,
          severity: SEVERITY.ERROR,
          date: en.date,
          employeeId: empId,
          message: 'Assigned shift no longer exists',
        });
        continue;
      }
      if (shift && shift.status !== 'ACTIVE') {
        push({
          code: CONFLICT.SHIFT_INACTIVE,
          severity: SEVERITY.ERROR,
          date: en.date,
          employeeId: empId,
          message: `Shift ${shift.code} is inactive`,
        });
      }
      if (en.type === 'SHIFT' && holidays?.has(en.date)) {
        push({
          code: CONFLICT.HOLIDAY_OVER_ASSIGNED,
          severity: SEVERITY.WARNING,
          date: en.date,
          employeeId: empId,
          message: `${holidays.get(en.date).name} is a holiday — this shift will be paid as worked`,
        });
      }
      if (en.type === 'SHIFT' && leaves?.has(`${empId}|${en.date}`)) {
        push({
          code: CONFLICT.EMPLOYEE_ON_LEAVE,
          severity: SEVERITY.ERROR,
          date: en.date,
          employeeId: empId,
          message: 'Employee has approved leave on this date',
        });
      }

      if (en.type !== 'SHIFT' || !shift) continue;

      const inst = resolveShiftInstance(shift, en.date);
      const next = sorted[i + 1];
      if (!next || next.type !== 'SHIFT') continue;
      const nextShift = next.shift ? shiftMap.get(String(next.shift)) : null;
      if (!nextShift) continue;

      const nextInst = resolveShiftInstance(nextShift, next.date);
      const gap = minutesBetween(inst.endAt, nextInst.startAt);

      if (gap < 0) {
        push({
          code: CONFLICT.SHIFT_OVERLAP,
          severity: SEVERITY.ERROR,
          date: next.date,
          employeeId: empId,
          message: `Shift ${nextShift.code} on ${next.date} starts before shift ${shift.code} on ${en.date} ends`,
        });
      } else if (gap < restLimit) {
        push({
          code: CONFLICT.INSUFFICIENT_REST,
          severity: SEVERITY.ERROR,
          date: next.date,
          employeeId: empId,
          message: `Only ${Math.round(gap / 60 * 10) / 10}h rest between shifts (minimum ${settings?.minRestHours ?? 11}h)`,
        });
      }
    }
  }

  // Staffing per day per shift
  for (const date of dates || []) {
    const dayEntries = entries.filter((e) => e.date === date && e.type === 'SHIFT');
    const byShift = new Map();
    dayEntries.forEach((e) => {
      const k = String(e.shift);
      byShift.set(k, (byShift.get(k) || 0) + 1);
    });
    for (const [shiftId, count] of byShift) {
      const shift = shiftMap.get(shiftId);
      if (!shift) continue;
      if (shift.minStaffing && count < shift.minStaffing) {
        push({
          code: CONFLICT.UNDER_STAFFED,
          severity: SEVERITY.WARNING,
          date,
          shiftId,
          message: `${shift.code} on ${date} has ${count} of ${shift.minStaffing} required staff`,
        });
      }
      if (shift.maxStaffing && count > shift.maxStaffing) {
        push({
          code: CONFLICT.OVER_STAFFED,
          severity: SEVERITY.WARNING,
          date,
          shiftId,
          message: `${shift.code} on ${date} has ${count} staff, above the ${shift.maxStaffing} cap`,
        });
      }
    }

    // Unassigned employees
    const assigned = new Set(dayEntries.map((e) => String(e.employee)));
    const offOrHoliday = new Set(
      entries.filter((e) => e.date === date && e.type !== 'SHIFT').map((e) => String(e.employee))
    );
    for (const emp of employees) {
      const key = String(emp._id);
      if (emp.status !== 'ACTIVE') continue;
      if (assigned.has(key) || offOrHoliday.has(key)) continue;
      push({
        code: CONFLICT.UNASSIGNED_EMPLOYEE,
        severity: SEVERITY.WARNING,
        date,
        employeeId: key,
        message: `${emp.firstName} ${emp.lastName} has no roster entry for ${date}`,
      });
    }
  }

  const errors = issues.filter((i) => i.severity === SEVERITY.ERROR);
  const warnings = issues.filter((i) => i.severity === SEVERITY.WARNING);
  return { issues, byCell, errors, warnings };
}

module.exports = { validateRoster };
