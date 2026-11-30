class AppError extends Error {
  constructor(code, message, status = 400, details) {
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Validation failed', details) {
    super('VALIDATION_ERROR', message, 422, details);
  }
}
class AuthError extends AppError {
  constructor(code = 'UNAUTHENTICATED', message = 'Authentication required') {
    super(code, message, 401);
  }
}
class ForbiddenError extends AppError {
  constructor(code = 'FORBIDDEN', message = 'You do not have access to this resource') {
    super(code, message, 403);
  }
}
class NotFoundError extends AppError {
  constructor(resource = 'Resource') {
    super('NOT_FOUND', `${resource} not found`, 404);
  }
}
class ConflictError extends AppError {
  constructor(code, message, details) {
    super(code, message, 409, details);
  }
}
class BusinessRuleError extends AppError {
  constructor(code, message, details) {
    super(code, message, 422, details);
  }
}

module.exports = {
  AppError,
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  BusinessRuleError,
};
