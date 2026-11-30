const { Types } = require('mongoose');
const { Employee, Department } = require('../models');
const { SCOPE, ROLES } = require('../config/constants');
const { ForbiddenError } = require('../utils/errors');

/** Employee-role guard: the target must be the actor. */
function assertSelf(actor, employeeId) {
  if (String(actor.employeeId) !== String(employeeId)) {
    throw new ForbiddenError('OUT_OF_SCOPE', 'You can only access your own records');
  }
}

function assertNotSelf(actor, subjectEmployeeId) {
  if (String(actor.employeeId) === String(subjectEmployeeId)) {
    throw new ForbiddenError('SELF_APPROVAL_FORBIDDEN', 'You cannot approve your own request');
  }
}

/**
 * Manager guard: the target employee must report to the actor OR be in the actor's managed
 * department. Admin bypasses.
 */
async function assertDepartmentScope(actor, employeeOrId, { requireManager = false } = {}) {
  if (actor.scope === SCOPE.GLOBAL) return true;
  if (actor.scope === SCOPE.SELF) throw new ForbiddenError('OUT_OF_SCOPE', 'You can only access your own records');

  const employee =
    employeeOrId && (typeof employeeOrId === 'string' || employeeOrId instanceof Types.ObjectId)
      ? await Employee.findById(employeeOrId).lean()
      : employeeOrId;
  if (!employee) throw new ForbiddenError('OUT_OF_SCOPE', 'You cannot access this employee');

  const managed = await managedDepartmentIds(actor);
  const sameDept = managed.some((id) => String(id) === String(employee.department));
  const reportsToMe = String(employee.reportingManager) === String(actor.employeeId);

  if (requireManager && !reportsToMe && !sameDept) {
    throw new ForbiddenError('OUT_OF_SCOPE', 'This employee does not report to you');
  }
  if (!sameDept && !reportsToMe) {
    throw new ForbiddenError('OUT_OF_SCOPE', 'You cannot access this employee');
  }
  return true;
}

/** Departments where the actor is manager or supervises at least one employee. */
async function managedDepartmentIds(actor) {
  if (actor.scope === SCOPE.GLOBAL) return null;
  const [asManager, supervised] = await Promise.all([
    Department.find({ manager: actor.employeeId, isDeleted: false, status: 'ACTIVE' }).select('_id').lean(),
    Employee.find({ reportingManager: actor.employeeId, isDeleted: false }).select('department').lean(),
  ]);
  const ids = new Set(asManager.map((d) => String(d._id)));
  supervised.forEach((e) => ids.add(String(e.department)));
  return [...ids];
}

/**
 * Layer 5: build the scope filter for a query. The actor's scope always wins.
 */
async function scopeFilter(actor, departmentField = 'department') {
  if (actor.scope === SCOPE.GLOBAL) return {};
  if (actor.scope === SCOPE.SELF) return {};
  const ids = await managedDepartmentIds(actor);
  if (!ids.length) return { [departmentField]: { $in: [] } };
  return { [departmentField]: { $in: ids } };
}

async function assertIsManagerOf(actor, employeeId) {
  if (actor.scope === SCOPE.GLOBAL) return true;
  if (actor.scope === SCOPE.SELF) throw new ForbiddenError('OUT_OF_SCOPE');
  if (actor.role !== ROLES.MANAGER) throw new ForbiddenError('OUT_OF_SCOPE');
  const employee = await Employee.findById(employeeId).select('reportingManager department').lean();
  if (!employee) throw new ForbiddenError('OUT_OF_SCOPE');
  if (String(employee.reportingManager) === String(actor.employeeId)) return true;
  const managed = await managedDepartmentIds(actor);
  if (managed.some((id) => String(id) === String(employee.department))) return true;
  throw new ForbiddenError('OUT_OF_SCOPE', 'This employee does not report to you');
}

module.exports = {
  assertSelf,
  assertNotSelf,
  assertDepartmentScope,
  assertIsManagerOf,
  managedDepartmentIds,
  scopeFilter,
};

