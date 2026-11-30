const express = require('express');
const {
  ROLES,
  ATT_STATUS,
  LEAVE_STATUS,
  ROSTER_STATUS,
  CORRECTION_STATUS,
  SEVERITY,
  permissionsFor,
} = require('../config/constants');
const { authenticate } = require('../middleware/authenticate');

const router = express.Router();

router.use('/auth', require('./auth.routes'));
router.use('/departments', require('./department.routes'));
router.use('/employees', require('./employee.routes'));
router.use('/shifts', require('./shift.routes'));
router.use('/holidays', require('./holiday.routes'));
router.use('/rosters', require('./roster.routes'));
router.use('/attendance', require('./attendance.routes'));
router.use('/leave', require('./leave.routes'));
router.use('/notifications', require('./notification.routes'));
router.use('/dashboard', require('./dashboard.routes'));
router.use('/reports', require('./report.routes'));
router.use('/audit', require('./audit.routes'));
router.use('/settings', require('./settings.routes'));

/** Enumerations the client needs to render labels and colours consistently. */
router.get('/meta', authenticate, (req, res) => {
  res.json({
    success: true,
    data: {
      roles: Object.values(ROLES),
      attendanceStatuses: Object.values(ATT_STATUS),
      leaveStatuses: Object.values(LEAVE_STATUS),
      rosterStatuses: Object.values(ROSTER_STATUS),
      correctionStatuses: Object.values(CORRECTION_STATUS),
      severities: Object.values(SEVERITY),
      permissions: permissionsFor(req.auth.role),
      timezone: require('../config/env').timezone,
    },
  });
});

module.exports = router;
