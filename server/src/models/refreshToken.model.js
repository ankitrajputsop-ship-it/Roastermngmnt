const { Schema, model } = require('mongoose');

const refreshTokenSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    rotatedAt: Date,
    revokedAt: Date,
    revokedReason: {
      type: String,
      enum: ['LOGOUT', 'ROTATED', 'REUSE_DETECTED', 'ROLE_CHANGED', 'DEACTIVATED', 'PASSWORD_CHANGED', 'LOGOUT_ALL'],
    },
    replacedBy: { type: Schema.Types.ObjectId, ref: 'RefreshToken' },
    ip: String,
    userAgent: String,
    lastUsedAt: Date,
  },
  { timestamps: true }
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenSchema.index({ user: 1, revokedAt: 1 });

module.exports = model('RefreshToken', refreshTokenSchema);
