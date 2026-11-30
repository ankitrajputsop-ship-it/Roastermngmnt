const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const { query } = require('../services/audit.service');
const { SCOPE } = require('../config/constants');
const { managedDepartmentIds } = require('../services/guards');

const router = express.Router();
router.use(authenticate);
router.use(requireRole('ADMIN', 'MANAGER'));

router.get('/', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.entityType) filter.entityType = req.query.entityType;
  if (req.query.entityId) filter.entityId = req.query.entityId;
  if (req.query.actor) filter.actor = req.query.actor;
  if (req.query.from || req.query.to) {
    filter.at = {};
    if (req.query.from) filter.at.$gte = new Date(req.query.from);
    if (req.query.to) filter.at.$lte = new Date(`${req.query.to}T23:59:59.999Z`);
  }
  if (req.auth.scope === SCOPE.DEPARTMENT) {
    const ids = await managedDepartmentIds(req.auth);
    filter.department = { $in: ids };
  }

  const page = Number(req.query.page || 1);
  const limit = Math.min(Number(req.query.limit || 25), 100);
  const { rows, total } = await query({ filter, page, limit });
  res.json({ success: true, data: rows, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}));

module.exports = router;
