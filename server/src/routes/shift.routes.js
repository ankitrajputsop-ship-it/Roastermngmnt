const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/shift.service');
const { Employee } = require('../models');

const router = express.Router();
router.use(authenticate);

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');

const shiftSchema = z.object({
  name: z.string().min(1).max(60),
  code: z.string().min(1).max(5),
  startTime: time,
  endTime: time,
  breakMinutes: z.number().int().min(0).max(240).optional(),
  graceMinutes: z.number().int().min(0).max(120).optional(),
  minStaffing: z.number().int().min(0).max(500).optional(),
  maxStaffing: z.number().int().min(0).max(500).optional(),
  colour: z.string().max(16).optional(),
});

router.get('/', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.list({ status: req.query.status, search: req.query.search }) });
}));

/** Today's resolved shift for the caller — drives the punch card. */
router.get('/today', asyncHandler(async (req, res) => {
  const employee = req.auth.employee || (await Employee.findById(req.auth.employeeId).lean());
  res.json({ success: true, data: await svc.todayFor(employee, req.query.date) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.params.id) });
}));

router.post('/', requireRole('ADMIN'), validate(shiftSchema), asyncHandler(async (req, res) => {
  const ctx = { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id };
  res.status(201).json({ success: true, data: await svc.create(req.auth, req.body, ctx) });
}));

router.patch('/:id', requireRole('ADMIN'), validate(shiftSchema.partial()), asyncHandler(async (req, res) => {
  const ctx = { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id };
  res.json({ success: true, data: await svc.update(req.auth, req.params.id, req.body, ctx) });
}));

router.patch('/:id/status', requireRole('ADMIN'), validate(z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) })), asyncHandler(async (req, res) => {
  const ctx = { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id };
  res.json({ success: true, data: await svc.setStatus(req.auth, req.params.id, req.body.status, ctx) });
}));

module.exports = router;
