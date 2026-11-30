const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/department.service');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

const createSchema = z.object({
  name: z.string().min(2).max(100),
  code: z.string().min(2).max(10).regex(/^[A-Za-z0-9]+$/).transform((s) => s.toUpperCase()),
  description: z.string().max(500).optional(),
  headId: objectId.optional(),
  managerId: objectId.optional(),
});

const updateSchema = createSchema.partial();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search, status } = req.query;
    const page = Number(req.query.page || 1);
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const { rows, total } = await svc.list(req.auth, { search, status, page, limit });
    res.json({ success: true, data: rows, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  })
);

router.get('/options', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.options() });
}));

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await svc.getById(req.params.id) });
  })
);

router.get(
  '/:id/employees',
  asyncHandler(async (req, res) => {
    const page = Number(req.query.page || 1);
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const { rows, total } = await svc.employees(req.auth, req.params.id, { page, limit });
    res.json({ success: true, data: rows, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  })
);

router.post(
  '/',
  requireRole('ADMIN'),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const dto = {
      ...req.body,
      head: req.body.headId,
      manager: req.body.managerId,
    };
    delete dto.headId;
    delete dto.managerId;
    const doc = await svc.create(req.auth, dto, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
    res.status(201).json({ success: true, data: doc });
  })
);

router.patch(
  '/:id',
  requireRole('ADMIN'),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const dto = { ...req.body };
    if (req.body.headId !== undefined) dto.head = req.body.headId;
    if (req.body.managerId !== undefined) dto.manager = req.body.managerId;
    delete dto.headId;
    delete dto.managerId;
    const doc = await svc.update(req.auth, req.params.id, dto, {
      userId: req.auth.userId,
      role: req.auth.role,
      ip: req.ip,
      requestId: req.id,
    });
    res.json({ success: true, data: doc });
  })
);

router.patch(
  '/:id/status',
  requireRole('ADMIN'),
  validate(z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) })),
  asyncHandler(async (req, res) => {
    const doc = await svc.setStatus(req.auth, req.params.id, req.body.status, {
      userId: req.auth.userId,
      role: req.auth.role,
      ip: req.ip,
      requestId: req.id,
    });
    res.json({ success: true, data: doc });
  })
);

module.exports = router;
