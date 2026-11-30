const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User, Employee } = require('../models');
const { AuthError } = require('../utils/errors');
const { SCOPE, ROLES } = require('../config/constants');

function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtAccessSecret, { issuer: 'wms', audience: 'wms-client' });
}

/**
 * Layer 1: verify the JWT, then re-validate against the DB so that role changes and
 * deactivation take effect immediately (tokenVersion check).
 */
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AuthError('UNAUTHENTICATED', 'Authentication required');

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (e) {
      throw new AuthError('TOKEN_EXPIRED', 'Session expired, please sign in again');
    }

    const user = await User.findById(payload.sub).lean();
    if (!user || !user.isActive) throw new AuthError('ACCOUNT_DISABLED', 'Account is not active');
    if (user.tokenVersion !== payload.ver) throw new AuthError('TOKEN_EXPIRED', 'Session invalidated');

    const employee = await Employee.findOne({ _id: user.employee, isDeleted: false }).lean();

    req.auth = {
      userId: user._id,
      role: user.role,
      employeeId: user.employee,
      departmentId: user.department || employee?.department,
      scope: user.role === ROLES.ADMIN ? SCOPE.GLOBAL : user.role === ROLES.MANAGER ? SCOPE.DEPARTMENT : SCOPE.SELF,
      employee: employee || null,
    };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { authenticate, verifyAccessToken };

