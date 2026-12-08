const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CRITICAL: JWT_SECRET environment variable is required.');
    }
    return '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';
  }
  return process.env.JWT_SECRET;
};

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Authentication required.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Authentication required.',
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = {
      userId: String(decoded.userId || decoded.id || ''),
      role: decoded.role,
      name: decoded.name || '',
      email: decoded.email || '',
    };
    if (!req.user.userId) {
      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Invalid authentication token.',
      });
    }
    next();
  } catch {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Invalid or expired authentication token.',
    });
  }
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      code: 403,
      message: 'Forbidden: Insufficient permissions.',
    });
  }
  next();
};

const verifyInternalService = (req, res, next) => {
  const provided = req.headers['x-internal-secret'];
  const expected = getInternalSecret();
  if (!provided || typeof provided !== 'string') {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Unauthorized internal service call.',
    });
  }

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({
      success: false,
      code: 403,
      message: 'Forbidden internal service call.',
    });
  }
  next();
};

module.exports = {
  verifyToken,
  requireRole,
  verifyInternalService,
};
