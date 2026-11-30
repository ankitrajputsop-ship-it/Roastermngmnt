const { AuditLog } = require('../models');

const REDACTED = new Set(['passwordHash', 'password', 'token', 'tokenHash', 'refreshToken']);

function redact(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACTED.has(k)) {
      out[k] = '[redacted]';
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      out[k] = redact(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * The only writer to the audit trail. Never throws into the caller's business path.
 */
async function audit(action, payload, ctx = {}) {
  try {
    const { entityType, entityId, before, after, department, reason, actor, actorRole } = payload;
    const b = before ? redact(typeof before.toObject === 'function' ? before.toObject() : before) : undefined;
    const a = after ? redact(typeof after.toObject === 'function' ? after.toObject() : after) : undefined;

    let changedFields = [];
    if (b && a) {
      changedFields = Object.keys(a).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
    }

    await AuditLog.create({
      actor: actor || ctx.userId,
      actorRole: actorRole || ctx.role,
      action,
      entityType: entityType || 'SYSTEM',
      entityId,
      department,
      before: b,
      after: a,
      changedFields,
      reason,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[audit] failed to write entry', action, e.message);
  }
}

async function query({ filter = {}, page = 1, limit = 20 }) {
  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ at: -1 }).skip(skip).limit(limit).populate('actor', 'email role').lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { rows, total };
}

module.exports = { audit, query, redact };
