const { Notification, User } = require('../models');
const { emitToUser, emitToRole } = require('../config/socket');

/**
 * Persist first, then emit (ADR-12). Duplicate keys are swallowed because the notification
 * already exists — this is the idempotency guarantee.
 */
async function notify({
  recipientId,
  recipientRole,
  department,
  type,
  title,
  body,
  entityType,
  entityId,
  actionUrl,
  meta,
  priority = 'NORMAL',
  idempotencyKey,
}) {
  try {
    const doc = await Notification.create({
      recipient: recipientId,
      recipientRole,
      department,
      type,
      title,
      body,
      entityType,
      entityId,
      actionUrl,
      meta,
      priority,
      idempotencyKey,
      emailStatus: 'SKIPPED',
    });
    emitToUser(recipientId, 'notification:new', {
      id: doc._id,
      type,
      title,
      body,
      actionUrl,
      priority,
      createdAt: doc.createdAt,
    });
    return doc;
  } catch (e) {
    if (e.code === 11000) return null;
    // eslint-disable-next-line no-console
    console.warn('[notify] failed', type, e.message);
    return null;
  }
}

async function notifyMany(recipients, payload, keyFn) {
  const results = [];
  for (const r of recipients) {
    // eslint-disable-next-line no-await-in-loop
    results.push(
      await notify({
        ...payload,
        recipientId: r.userId,
        recipientRole: r.role,
        department: r.departmentId,
        idempotencyKey: keyFn(r),
      })
    );
  }
  return results.filter(Boolean);
}

/** All active Admin users as recipients. */
async function adminRecipients() {
  const users = await User.find({ role: 'ADMIN', isActive: true }).select('_id role department').lean();
  return users.map((u) => ({ userId: u._id, role: u.role, departmentId: u.department }));
}

async function recipientsForEmployees(employees) {
  if (!employees.length) return [];
  const ids = employees.map((e) => e._id || e);
  const users = await User.find({ employee: { $in: ids }, isActive: true })
    .select('_id employee role department')
    .lean();
  return users.map((u) => ({ userId: u._id, role: u.role, departmentId: u.department }));
}

async function unreadCount(userId) {
  return Notification.countDocuments({ recipient: userId, readAt: null });
}

async function list(userId, { unread, page = 1, limit = 20 }) {
  const filter = { recipient: userId };
  if (unread) filter.readAt = null;
  const skip = (page - 1) * limit;
  const [rows, total, unreadTotal] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    unreadCount(userId),
  ]);
  return { rows, total, unreadTotal };
}

async function markRead(userId, id) {
  return Notification.findOneAndUpdate(
    { _id: id, recipient: userId },
    { $set: { readAt: new Date() } },
    { new: true }
  ).lean();
}

async function markAllRead(userId) {
  await Notification.updateMany({ recipient: userId, readAt: null }, { $set: { readAt: new Date() } });
}

module.exports = {
  notify,
  notifyMany,
  adminRecipients,
  recipientsForEmployees,
  unreadCount,
  list,
  markRead,
  markAllRead,
  emitToRole,
};
