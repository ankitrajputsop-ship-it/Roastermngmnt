const mongoose = require('mongoose');
const env = require('./env');

async function connectDb() {
  mongoose.set('strictQuery', true);
  // Note: do not enable `sanitizeFilter`. It rewrites every operator object
  // (e.g. { status: { $in: [...] } }) into an $eq comparison, which breaks
  // range and set filters used across the services. Input is validated with zod
  // and object ids are cast by Mongoose instead.

  mongoose.connection.on('connected', () =>
    console.log('[db] connected')
  );
  mongoose.connection.on('error', (e) => console.error('[db] error', e.message));
  mongoose.connection.on('disconnected', () => console.warn('[db] disconnected'));

  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 20,
  });
  return mongoose.connection;
}

module.exports = { connectDb, mongoose };
