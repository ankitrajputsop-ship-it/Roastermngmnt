const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/attendance.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const ctxOf = (req) => ({ userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });

/* ---------------------------------------------------------------- punch card */

router.get('/today', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.todayCard(req.auth) });
}));

router.post('/punch-in', validate(z.object({ source: z.enum(['WEB', 'MOBILE']).optional() })), asyncHandler(async (req, res) => {
  res.status(201).json({
    success: true,
    data: await svc.punchIn(req.auth, { source: req.body.source || 'WEB', ip: req.ip, userAgent: req.headers['user-agent'] }),
  });
}));

router.post('/punch-out', validate(z.object({ source: z.enum(['WEB', 'MOBILE']).optional() })), asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.punchOut(req.auth, { source: req.body.source || 'WEB', ip: req.ip, userAgent: req.headers['user-agent'] }),
  });
}));

/* -------------------------------------------------------------------- reads */

router.get('/me', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.listForEmployee(req.auth, req.auth.employeeId, { from: req.query.from, to: req.query.to }) });
}));

router.get('/team', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.teamDaily(req.auth, { date: req.query.date, departmentId: req.query.departmentId, status: req.query.status }),
  });
}));

router.get('/employee/:employeeId', asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.listForEmployee(req.auth, req.params.employeeId, { from: req.query.from, to: req.query.to }),
  });
}));

/* -------------------------------------------------------------- corrections */

router.get('/corrections', asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.listCorrections(req.auth, {
      status: req.query.status,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 20),
    }),
  });
}));

router.post('/corrections', validate(z.object({
  workDate: dateStr,
  type: z.enum(['IN', 'OUT', 'BOTH', 'MISSING_PUNCH_OUT', 'MISSING_PUNCH_IN']),
  requestedInAt: z.coerce.date().optional(),
  requestedOutAt: z.coerce.date().optional(),
  reason: z.string().min(10).max(500),
})), asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await svc.requestCorrection(req.auth, req.body, ctxOf(req)) });
}));

router.post('/corrections/:id/decide', requireRole('ADMIN', 'MANAGER'), validate(z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  comment: z.string().max(500).optional(),
})), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.decideCorrection(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

module.exports = router;
