const { Server } = require('socket.io');
const env = require('./env');
const { verifyAccessToken } = require('../middleware/authenticate');

let io = null;

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('UNAUTHENTICATED'));
      const payload = verifyAccessToken(token);
      socket.data.user = payload;
      return next();
    } catch (e) {
      return next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    const { sub, role, departmentId } = socket.data.user;
    socket.join(`user:${sub}`);
    if (departmentId) socket.join(`dept:${departmentId}`);
    if (role === 'ADMIN') socket.join('role:ADMIN');
    if (role === 'MANAGER') socket.join('role:MANAGER');

    socket.on('disconnect', () => {});
  });

  return io;
}

function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

function emitToDepartment(departmentId, event, payload) {
  if (io) io.to(`dept:${departmentId}`).emit(event, payload);
}

function emitToRole(role, event, payload) {
  if (io) io.to(`role:${role}`).emit(event, payload);
}

function revokeSession(userId) {
  emitToUser(userId, 'session:revoked', {});
}

module.exports = { initSocket, emitToUser, emitToDepartment, emitToRole, revokeSession };
