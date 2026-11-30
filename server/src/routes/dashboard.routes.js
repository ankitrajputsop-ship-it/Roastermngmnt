const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/dashboard.service');
const { ROLES } = require('../config/constants');

const router = express.Router();
router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => {
  if (req.auth.role === ROLES.EMPLOYEE) {
    return res.json({ success: true, data: await svc.employeeDashboard(req.auth) });
  }
  return res.json({
    success: true,
    data: await svc.overview(req.auth, { departmentId: req.query.departmentId }),
  });
}));

router.get('/departments', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.departmentBreakdown(req.auth) });
}));

module.exports = router;
