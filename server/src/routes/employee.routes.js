const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/employee.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

const createSchema = z.object({
  firstName: z.string().min(1).max(60),
  lastName: z.string().min(1).max(60),
  email: z.string().email().max(190),
  phone: z.string().max(20).optional(),
  departmentId: objectId,
  designation: z.string().min(1).max(100),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']).default('EMPLOYEE'),
  reportingManagerId: objectId.optional().nullable(),
  defaultShiftId: objectId.optional().nullable(),
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  joinDate: z.string().optional(),
  password: z.string().min(8).optional(),
});

const updateSchema = z.object({
  firstName: z.string().min(1).max(60).optional(),
  lastName: z.string().min(1).max(60).optional(),
  phone: z.string().max(20).optional(),
  designation: z.string().min(1).max(100).optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']).optional(),
  departmentId: objectId.optional(),
  reportingManagerId: objectId.nullable().optional(),
  defaultShiftId: objectId.nullable().optional(),
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
});

const selfSchema = z.object({
  phone: z.string().max(20).optional(),
  address: z
    .object({
      line1: z.string().max(120).optional(),
      line2: z.string().max(120).optional(),
      city: z.string().max(60).optional(),
      state: z.string().max(60).optional(),
      postalCode: z.string().max(20).optional(),
      country: z.string().max(60).optional(),
    })
    .optional(),
  emergencyContact: z
    .object({ name: z.string().max(60).optional(), relation: z.string().max(40).optional(), phone: z.string().max(20).optional() })
    .optional(),
});

router.get('/me', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.auth, req.auth.employeeId) });
}));

router.get('/options', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.options(req.auth, { departmentId: req.query.departmentId, role: req.query.role }) });
}));

router.get('/', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  const result = await svc.list(req.auth, {
    search: req.query.search,
    departmentId: req.query.departmentId,
    role: req.query.role,
    status: req.query.status,
    page: Number(req.query.page || 1),
    limit: Number(req.query.limit || 20),
  });
  res.json({ success: true, data: result.rows, meta: { page: result.page, limit: result.limit, total: result.total, totalPages: Math.ceil(result.total / result.limit) } });
}));

router.post('/', requireRole('ADMIN'), validate(createSchema), asyncHandler(async (req, res) => {
  const data = await svc.create(req.auth, req.body, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.status(201).json({ success: true, data });
}));

router.patch('/me', validate(selfSchema), asyncHandler(async (req, res) => {
  const data = await svc.updateSelf(req.auth, req.body, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.json({ success: true, data });
}));

router.get('/:id/attendance-summary', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.attendanceSummary(req.auth, req.params.id, req.query.month) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getById(req.auth, req.params.id) });
}));

router.patch('/:id', requireRole('ADMIN'), validate(updateSchema), asyncHandler(async (req, res) => {
  const data = await svc.update(req.auth, req.params.id, req.body, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.json({ success: true, data });
}));

router.patch('/:id/status', requireRole('ADMIN'), validate(z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) })), asyncHandler(async (req, res) => {
  const data = await svc.setStatus(req.auth, req.params.id, req.body.status, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.json({ success: true, data });
}));

router.post('/:id/reset-password', requireRole('ADMIN'), asyncHandler(async (req, res) => {
  const data = await svc.resetPassword(req.auth, req.params.id, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.json({ success: true, data });
}));

module.exports = router;
