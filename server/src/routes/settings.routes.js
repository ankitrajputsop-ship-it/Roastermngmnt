const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/requirePermission');
const svc = require('../services/settings.service');
const { audit } = require('../services/audit.service');

const router = express.Router();
router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.getSettings() });
}));

router.patch('/', requireRole('ADMIN'), validate(z.object({
  timezone: z.string().max(60).optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
  defaultWeeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  minRestHours: z.number().min(0).max(24).optional(),
  punchWindowBeforeMinutes: z.number().int().min(0).max(720).optional(),
  punchWindowAfterMinutes: z.number().int().min(0).max(1440).optional(),
  autoAbsentOffsetMinutes: z.number().int().min(0).max(720).optional(),
  missingPunchOutReminderMinutes: z.number().int().min(0).max(720).optional(),
  maxSessionHours: z.number().int().min(1).max(24).optional(),
  halfDayThresholdPercent: z.number().int().min(1).max(100).optional(),
  earlyDepartureThresholdMinutes: z.number().int().min(0).max(240).optional(),
  overtimeThresholdMinutes: z.number().int().min(0).max(240).optional(),
  exportMaxRows: z.number().int().min(100).max(500000).optional(),
  emailEnabled: z.boolean().optional(),
})), asyncHandler(async (req, res) => {
  const data = await svc.updateSettings(req.auth, req.body);
  await audit('SETTINGS_UPDATED', {
    entityType: 'SETTINGS',
    entityId: 'singleton',
    after: req.body,
  }, { userId: req.auth.userId, role: req.auth.role, ip: req.ip, requestId: req.id });
  res.json({ success: true, data });
}));

module.exports = router;
