const http = require('http');
const env = require('./config/env');
const { connectDb } = require('./config/db');
const { initSocket } = require('./config/socket');
const app = require('./app');
const { startScheduler } = require('./jobs/scheduler');

async function main() {
  await connectDb();

  const server = http.createServer(app);
  initSocket(server);

  if (env.enableScheduler) startScheduler();

  server.listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`\n  Shift & Attendance API ready on http://localhost:${env.port}`);
    console.log(`  Environment: ${env.nodeEnv}   Timezone: ${env.timezone}\n`);
  });

  const shutdown = async (signal) => {
    // eslint-disable-next-line no-console
    console.log(`\n[${signal}] shutting down...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[fatal] failed to start server:', err.message);
  process.exit(1);
});
