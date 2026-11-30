const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/holiday.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

const holidaySchema = z.object({
  name: z.string().min(2).max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  type: z.enum(['PUBLIC', 'RESTRICTED', 'OPTIONAL']).optional(),
  departmentId: objectId.nullable().optional(),
  isPaid: z.boolean().optional(),
});

const ctxOf = (req) => ({ userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });

router.get('/', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.list({ year: req.query.year, departmentId: req.query.departmentId }) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.params.id) });
}));

router.post('/', requireRole('ADMIN'), validate(holidaySchema), asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await svc.create(req.auth, req.body, ctxOf(req)) });
}));

router.patch('/:id', requireRole('ADMIN'), validate(holidaySchema.partial()), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.update(req.auth, req.params.id, req.body, ctxOf(req)) });
}));

router.delete('/:id', requireRole('ADMIN'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.remove(req.auth, req.params.id, ctxOf(req)) });
}));

module.exports = router;
