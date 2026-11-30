const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { User, Employee, Department, RefreshToken } = require('../models');
const { AuthError, ValidationError, ForbiddenError } = require('../utils/errors');
const { permissionsFor, ROLES } = require('../config/constants');
const { audit } = require('./audit.service');
const { revokeSession } = require('../config/socket');

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

function signAccess(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      employeeId: String(user.employee),
      departmentId: user.department ? String(user.department) : null,
      ver: user.tokenVersion,
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessTtl, issuer: 'wms', audience: 'wms-client' }
  );
}

async function issueRefresh(user, ctx, familyId) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + env.jwtRefreshDays * 86400000);
  const doc = await RefreshToken.create({
    user: user._id,
    familyId: familyId || crypto.randomUUID(),
    tokenHash: sha256(raw),
    expiresAt,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { raw, doc, expiresAt };
}

async function buildIdentity(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new AuthError('UNAUTHENTICATED', 'Account not found');
  const employee = await Employee.findById(user.employee).populate('department', 'name code').lean();
  const manager = employee?.reportingManager
    ? await Employee.findById(employee.reportingManager).select('firstName lastName').lean()
    : null;

  return {
    id: String(user._id),
    email: user.email,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    permissions: permissionsFor(user.role),
    scope: user.role === ROLES.ADMIN ? 'GLOBAL' : user.role === ROLES.MANAGER ? 'DEPARTMENT' : 'SELF',
    employee: employee
      ? {
          id: String(employee._id),
          employeeCode: employee.employeeCode,
          firstName: employee.firstName,
          lastName: employee.lastName,
          fullName: `${employee.firstName} ${employee.lastName}`,
          designation: employee.designation,
          weeklyOffDays: employee.weeklyOffDays,
          department: employee.department
            ? { id: String(employee.department._id), name: employee.department.name, code: employee.department.code }
            : null,
          reportingManager: manager ? `${manager.firstName} ${manager.lastName}` : null,
        }
      : null,
  };
}

async function login({ email, password }, ctx) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !user.isActive) {
    await audit('USER_LOGIN_FAILED', { entityType: 'USER', entityId: user?._id, reason: 'unknown_or_inactive' }, ctx);
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AuthError('ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.');
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    user.failedLoginCount += 1;
    if (user.failedLoginCount >= 5) user.lockedUntil = new Date(Date.now() + 15 * 60000);
    await user.save();
    await audit('USER_LOGIN_FAILED', { entityType: 'USER', entityId: user._id, reason: 'bad_password' }, ctx);
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccess(user);
  const { raw, expiresAt } = await issueRefresh(user, ctx);
  await audit('USER_LOGIN', { entityType: 'USER', entityId: user._id }, ctx);
  return {
    accessToken,
    refreshToken: raw,
    refreshExpiresAt: expiresAt,
    user: await buildIdentity(user._id),
  };
}

async function refresh(rawToken, ctx) {
  if (!rawToken) throw new AuthError('UNAUTHENTICATED', 'No session found');
  const doc = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!doc) throw new AuthError('INVALID_REFRESH', 'Your session has ended. Please sign in again.');

  if (doc.revokedAt) {
    await RefreshToken.updateMany(
      { familyId: doc.familyId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'REUSE_DETECTED' } }
    );
    await audit('TOKEN_REUSE_DETECTED', { entityType: 'USER', entityId: doc.user }, ctx);
    revokeSession(String(doc.user));
    throw new AuthError('TOKEN_REUSE_DETECTED', 'Your session has ended. Please sign in again.');
  }
  if (doc.expiresAt < new Date()) throw new AuthError('INVALID_REFRESH', 'Your session has expired.');

  const user = await User.findById(doc.user);
  if (!user || !user.isActive) throw new AuthError('ACCOUNT_DISABLED', 'Account is not active');

  const { raw, doc: nextDoc } = await issueRefresh(user, ctx, doc.familyId);
  doc.rotatedAt = new Date();
  doc.revokedAt = new Date();
  doc.revokedReason = 'ROTATED';
  doc.replacedBy = nextDoc._id;
  doc.lastUsedAt = new Date();
  await doc.save();

  return {
    accessToken: signAccess(user),
    refreshToken: raw,
    refreshExpiresAt: nextDoc.expiresAt,
    user: await buildIdentity(user._id),
  };
}

async function logout(rawToken, ctx) {
  if (!rawToken) return;
  const doc = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!doc) return;
  doc.revokedAt = doc.revokedAt || new Date();
  doc.revokedReason = doc.revokedReason || 'LOGOUT';
  await doc.save();
  await audit('USER_LOGOUT', { entityType: 'USER', entityId: doc.user }, ctx);
}

async function logoutAll(userId, ctx) {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'LOGOUT_ALL' } }
  );
  await audit('USER_LOGOUT', { entityType: 'USER', entityId: userId, reason: 'all_sessions' }, ctx);
}

async function changePassword(userId, { currentPassword, newPassword }, ctx) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw new AuthError('UNAUTHENTICATED');
  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) throw new ValidationError('Current password is incorrect');

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.mustChangePassword = false;
  user.passwordChangedAt = new Date();
  user.tokenVersion += 1;
  await user.save();

  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'PASSWORD_CHANGED' } }
  );
  await audit('USER_PASSWORD_CHANGED', { entityType: 'USER', entityId: user._id }, ctx);
}

async function me(userId) {
  return buildIdentity(userId);
}

module.exports = { login, refresh, logout, logoutAll, changePassword, me, buildIdentity, signAccess, sha256 };
