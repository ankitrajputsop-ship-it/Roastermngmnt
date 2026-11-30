const mongoose = require('mongoose');

/**
 * Runs `fn(session)` inside a transaction when the deployment supports it (replica set),
 * and degrades to a plain execution on a standalone mongod so local development works.
 */
async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    const msg = String(err && err.message);
    const unsupported =
      err.code === 20 ||
      err.codeName === 'IllegalOperation' ||
      msg.includes('Transaction numbers are only allowed') ||
      msg.includes('replica set') ||
      msg.includes('mongos');

    if (unsupported) {
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

/** Options bag for model calls that may be inside a transaction. */
const opt = (session) => (session ? { session } : {});

module.exports = { withTransaction, opt };
