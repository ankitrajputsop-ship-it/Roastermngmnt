require('dotenv').config();

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') {
    // eslint-disable-next-line no-console
    console.error(`[config] Missing required env var: ${name}`);
    process.exit(1);
  }
  return v;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 5000),
  mongoUri: required('MONGO_URI', 'mongodb://127.0.0.1:27017/wms'),
  jwtAccessSecret: required(
    'JWT_ACCESS_SECRET',
    'dev_only_secret_please_change_0123456789_0123456789_0123456789_0123456789'
  ),
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || '15m',
  jwtRefreshDays: Number(process.env.JWT_REFRESH_TTL_DAYS || 7),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  timezone: process.env.ORG_TIMEZONE || 'Asia/Kolkata',
  enableScheduler: String(process.env.ENABLE_SCHEDULER || 'true') === 'true',
  enableEmail: String(process.env.ENABLE_EMAIL || 'false') === 'true',
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@example.com',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'Admin@123',
  storageDir: process.env.STORAGE_DIR || './storage',
};

module.exports = env;
