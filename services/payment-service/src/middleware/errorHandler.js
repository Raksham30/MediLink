class AppError extends Error {
  constructor(message, statusCode = 500, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code || statusCode;
  }
}

/**
 * Centralized sanitized error handler for Payment Service.
 * Never leaks secrets, internal tokens, or stack traces in production.
 */
const errorHandler = (err, req, res, _next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let code = err.code || statusCode;

  if (err.name === 'ValidationError') {
    statusCode = 400;
    code = 400;
    message = Object.values(err.errors || {})
      .map((e) => e.message)
      .join(', ') || message;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    code = 400;
    message = 'Invalid resource identifier format.';
  } else if (err.code === 11000) {
    statusCode = 409;
    code = 409;
    message = 'Duplicate payment record conflict.';
  }

  // Never log secrets
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[PaymentService] ${statusCode} ${code}: ${message}`);
  }

  res.status(statusCode).json({
    success: false,
    code,
    message: statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : message,
  });
};

module.exports = {
  AppError,
  errorHandler,
};
