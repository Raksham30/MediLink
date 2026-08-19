const { AppError } = require('./errorHandler');

/**
 * Middleware factory: checks req.user.role against allowed roles.
 * Must be used AFTER verifyToken middleware in the middleware chain.
 *
 * Usage:
 *   router.get('/admin-only', verifyToken, requireRole('admin'), handler);
 *   router.get('/staff', verifyToken, requireRole('doctor', 'admin'), handler);
 */
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('Access denied. Insufficient permissions.', 403)
      );
    }

    next();
  };
};

module.exports = requireRole;
