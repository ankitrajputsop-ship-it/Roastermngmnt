const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/authenticate');
const svc = require('../services/notification.service');

const router = express.Router();
router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => {
  const result = await svc.list(req.auth.userId, {
    unread: req.query.unread === 'true',
    page: Number(req.query.page || 1),
    limit: Number(req.query.limit || 20),
  });
  res.json({ success: true, data: result.rows, meta: { total: result.total, unread: result.unreadTotal } });
}));

router.get('/unread-count', asyncHandler(async (req, res) => {
  res.json({ success: true, data: { count: await svc.unreadCount(req.auth.userId) } });
}));

router.post('/:id/read', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await svc.markRead(req.auth.userId, req.params.id) });
}));

router.post('/read-all', asyncHandler(async (req, res) => {
  await svc.markAllRead(req.auth.userId);
  res.json({ success: true, data: { ok: true } });
}));

module.exports = router;
