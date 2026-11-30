const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/report.service');

const router = express.Router();
router.use(authenticate);

const BUILDERS = {
  attendance: (actor, q) => svc.attendanceReport(actor, q),
  leave: (actor, q) => svc.leaveReport(actor, q),
  roster: (actor, q) => svc.rosterReport(actor, q),
  headcount: (actor, q) => svc.headcountReport(actor, q),
};

function query(req) {
  return {
    from: req.query.from,
    to: req.query.to,
    weekStart: req.query.weekStart,
    departmentId: req.query.departmentId,
    employeeId: req.query.employeeId,
    status: req.query.status,
  };
}

router.get('/:kind', asyncHandler(async (req, res) => {
  const builder = BUILDERS[req.params.kind];
  if (!builder) {
    return res.status(404).json({ success: false, error: { code: 'UNKNOWN_REPORT', message: 'Unknown report type' } });
  }
  const report = await builder(req.auth, query(req));

  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${svc.fileName(report.title, 'csv')}"`);
    return res.send(svc.toCsv(report));
  }
  if (req.query.format === 'xlsx') {
    const buffer = await svc.toXlsx(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${svc.fileName(report.title, 'xlsx')}"`);
    return res.send(buffer);
  }
  return res.json({ success: true, data: report });
}));

router.post('/:kind/export', requireRole('ADMIN', 'MANAGER'), asyncHandler(async (req, res) => {
  const builder = BUILDERS[req.params.kind];
  if (!builder) {
    return res.status(404).json({ success: false, error: { code: 'UNKNOWN_REPORT', message: 'Unknown report type' } });
  }
  const report = await builder(req.auth, query(req));
  const format = req.body.format === 'csv' ? 'csv' : 'xlsx';
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${svc.fileName(report.title, 'csv')}"`);
    return res.send(svc.toCsv(report));
  }
  const buffer = await svc.toXlsx(report);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${svc.fileName(report.title, 'xlsx')}"`);
  return res.send(buffer);
}));

module.exports = router;
