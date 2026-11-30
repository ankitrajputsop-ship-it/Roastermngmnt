const { AppError } = require('../utils/errors');

function notFound(req, res, next) {
  next(new AppError('NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`, 404));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'Something went wrong';
  let details = err.details;

  // Duplicate key
  if (err.name === 'MongoServerError' && err.code === 11000) {
    status = 409;
    code = 'DUPLICATE_KEY';
    const field = Object.keys(err.keyPattern || {})[0] || 'value';
    message = `A record with the same ${field} already exists`;
  }

  // Mongoose validation
  if (err.name === 'ValidationError' && err.errors) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Please check the submitted values';
    details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
  }

  // Cast error (bad ObjectId)
  if (err.name === 'CastError') {
    status = 400;
    code = 'INVALID_ID';
    message = 'Invalid identifier supplied';
  }

  if (status >= 500) {
    // eslint-disable-next-line no-console
    console.error('[error]', { requestId: req.id, code, message: err.message, stack: err.stack });
    message = 'An unexpected error occurred. Please try again.';
  }

  res.status(status).json({
    success: false,
    error: { code, message, ...(details ? { details } : {}) },
    requestId: req.id,
  });
}

module.exports = { notFound, errorHandler };
