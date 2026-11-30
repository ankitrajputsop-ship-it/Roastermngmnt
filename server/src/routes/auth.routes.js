const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requirePermission } = require('../middleware/requirePermission');
const authService = require('../services/auth.service');
const env = require('../config/env');

const router = express.Router();

const COOKIE = 'wms_refresh';

function setRefreshCookie(res, token, expiresAt) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    expires: expiresAt,
    path: '/',
  });
}

const loginSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
});

router.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.login(req.body, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
      requestId: req.id,
    });
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    res.json({
      success: true,
      data: { accessToken: result.accessToken, user: result.user },
    });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[COOKIE];
    const result = await authService.refresh(raw, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
      requestId: req.id,
    });
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    res.json({ success: true, data: { accessToken: result.accessToken, user: result.user } });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    await authService.logout(req.cookies?.[COOKIE], {
      ip: req.ip,
      userAgent: req.get('user-agent'),
      requestId: req.id,
    });
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ success: true, data: { ok: true } });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const identity = await authService.me(req.auth.userId);
    res.json({ success: true, data: identity });
  })
);

router.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    await authService.changePassword(req.auth.userId, req.body, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
      requestId: req.id,
    });
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ success: true, data: { ok: true, reauthRequired: true } });
  })
);

router.post(
  '/logout-all',
  authenticate,
  requirePermission('employee.read.self'),
  asyncHandler(async (req, res) => {
    await authService.logoutAll(req.auth.userId, { requestId: req.id, ip: req.ip });
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ success: true, data: { ok: true } });
  })
);

module.exports = router;
