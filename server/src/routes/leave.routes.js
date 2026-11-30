const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/leave.service');
const { LeaveType } = require('../models');
const { audit } = require('../services/audit.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const ctxOf = (req) => ({ userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });

/* ------------------------------------------------------------------- types */

router.get('/types', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.types() });
}));

router.patch('/types/:id', requireRole('ADMIN'), validate(z.object({
  name: z.string().min(2).max(60).optional(),
  annualAllocation: z.number().min(0).max(365).optional(),
  maxDaysPerRequest: z.number().int().min(1).max(365).optional(),
  minNoticeDays: z.number().int().min(0).max(90).optional(),
  maxBackdateDays: z.number().int().min(0).max(90).optional(),
  requiresDocument: z.boolean().optional(),
  allowHalfDay: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  colour: z.string().max(16).optional(),
})), asyncHandler(async (req, res) => {
  const doc = await LeaveType.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true }).lean();
  await audit('LEAVE_TYPE_UPDATED', { entityType: 'LEAVE_TYPE', entityId: req.params.id, after: req.body }, ctxOf(req));
  res.json({ success: true, data: doc });
}));

/* ---------------------------------------------------------------- balances */

router.get('/balances', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.balances(req.auth, req.query.employeeId, req.query.year) });
}));

router.get('/balances/:employeeId', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.balances(req.auth, req.params.employeeId, req.query.year) });
}));

router.post('/balances/adjust', requireRole('ADMIN'), validate(z.object({
  employeeId: objectId,
  leaveTypeId: objectId,
  year: z.number().int().min(2000).max(2100).optional(),
  delta: z.number().refine((n) => n !== 0, 'Adjustment cannot be zero'),
  reason: z.string().min(5).max(200),
})), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.adjust(req.auth, req.body, ctxOf(req)) });
}));

/* ------------------------------------------------------------ applications */

router.get('/inbox', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.inbox(req.auth, { page: Number(req.query.page || 1), limit: Number(req.query.limit || 20) }) });
}));

router.get('/calendar', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.calendar(req.auth, { from: req.query.from, to: req.query.to, departmentId: req.query.departmentId }) });
}));

router.get('/stats', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.stats(req.auth, { year: req.query.year }) });
}));

router.get('/', asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.list(req.auth, {
      status: req.query.status,
      employeeId: req.query.employeeId,
      from: req.query.from,
      to: req.query.to,
      scope: req.query.scope,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 20),
    }),
  });
}));

router.post('/', validate(z.object({
  leaveTypeId: objectId,
  fromDate: dateStr,
  toDate: dateStr,
  isHalfDay: z.boolean().optional(),
  halfDaySession: z.enum(['FIRST_HALF', 'SECOND_HALF']).optional(),
  reason: z.string().min(10).max(1000),
  documentFileId: objectId.optional(),
})), asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await svc.apply(req.auth, req.body, ctxOf(req)) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.auth, req.params.id) });
}));

router.post('/:id/decide', requireRole('ADMIN', 'MANAGER'), validate(z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  comment: z.string().max(500).optional(),
})), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.decide(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

router.post('/:id/cancel', validate(z.object({ reason: z.string().min(3).max(300) })), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.cancel(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

module.exports = router;
