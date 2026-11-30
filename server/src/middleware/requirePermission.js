const { can } = require('../config/constants');
const { ForbiddenError } = require('../utils/errors');

/** Layer 2: coarse permission gate on the route. */
function requirePermission(code) {
  return (req, res, next) => {
    if (!req.auth) return next(new ForbiddenError());
    if (!can(req.auth.role, code)) return next(new ForbiddenError('FORBIDDEN', 'You do not have permission for this action'));
    return next();
  };
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(new ForbiddenError('FORBIDDEN', 'You do not have permission for this action'));
    }
    return next();
  };
}

module.exports = { requirePermission, requireRole };
