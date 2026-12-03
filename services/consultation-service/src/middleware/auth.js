const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const getJwtSecret = () =>
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Strict JWT authentication middleware.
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
      userId: String(userId).trim(),
      role: String(decoded.role || 'patient').trim().toLowerCase(),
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

const verifyInternalService = (req, res, next) => {
  const provided = req.headers['x-internal-secret'];
  const expected = getInternalSecret();

  if (!provided || !expected || typeof provided !== 'string') {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Internal service authentication required.',
    });
  }

  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');

  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return res.status(403).json({
      success: false,
      code: 403,
      message: 'Invalid internal service credentials.',
    });
  }

  req.internalService = true;
  return next();
};

module.exports = {
  authenticate,
  requireRole,
  verifyInternalService,
};
