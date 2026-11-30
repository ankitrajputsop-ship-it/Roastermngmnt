const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/roster.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const ctxOf = (req) => ({ userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });

router.get('/my-week', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.myWeek(req.auth, req.query.weekStart) });
}));

router.get('/', asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await svc.list(req.auth, {
      departmentId: req.query.departmentId,
      weekStart: req.query.weekStart,
      status: req.query.status,
      limit: Number(req.query.limit || 50),
    }),
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.auth, req.params.id) });
}));

router.get('/:id/matrix', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.matrix(req.auth, req.params.id) });
}));

router.post('/generate', requireRole('ADMIN'), validate(z.object({
  departmentId: objectId,
  weekStart: dateStr,
  mode: z.enum(['ROTATION', 'SAME_SHIFT', 'COPY_PREVIOUS']).optional(),
  shiftId: objectId.optional(),
  notes: z.string().max(500).optional(),
})), asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await svc.generate(req.auth, req.body, ctxOf(req)) });
}));

router.patch('/:id/cells', requireRole('ADMIN'), validate(z.object({
  version: z.number().int().min(1),
  cells: z.array(z.object({
    employeeId: objectId,
    date: dateStr,
    type: z.enum(['SHIFT', 'OFF', 'HOLIDAY']),
    shiftId: objectId.nullable().optional(),
  })).min(1).max(500),
})), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.upsertCells(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

router.post('/:id/validate', requireRole('ADMIN'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.validate(req.auth, req.params.id) });
}));

router.post('/:id/publish', requireRole('ADMIN'), validate(z.object({
  version: z.number().int().min(1),
  notes: z.string().max(500).optional(),
})), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.publish(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

router.post('/:id/archive', requireRole('ADMIN'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.archive(req.auth, req.params.id, ctxOf(req)) });
}));

module.exports = router;
