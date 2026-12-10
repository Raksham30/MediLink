const jwt = require('jsonwebtoken');

const getJwtSecret = () =>
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

/**
 * Strict JWT authentication middleware for Payment Service.
 * Never trusts x-user-id headers or request-body user IDs.
 */
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Authentication required. Please provide a valid Bearer token.',
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const userId = decoded.userId || decoded.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Invalid access token payload.',
      });
    }

    req.user = {
      userId: String(userId),
      role: String(decoded.role || 'patient').toLowerCase(),
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Invalid or expired access token. Please log in again.',
    });
  }
};

/**
 * Role-based authorization middleware.
 */
const requireRole = (...roles) => {
  const allowed = roles.map((r) => String(r).toLowerCase());
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Authentication required.',
      });
    }

    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Insufficient permissions.',
      });
    }

    return next();
  };
};

module.exports = {
  authenticate,
  requireRole,
};
