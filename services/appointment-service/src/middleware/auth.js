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
 * Rejects missing, invalid, or expired Bearer tokens and never falls back to headers/body IDs.
 */
const strictAuthenticate = (req, res, next) => {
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

/**
 * Authenticates internal service-to-service calls via shared secret header `x-internal-secret`.
 * Uses constant-time comparison and ignores public identity headers or body userIds.
 */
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

/**
 * Legacy notification route authentication middleware (kept for notification endpoints).
 */
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const headerUserId = req.headers['x-user-id'];
  const headerUserRole = req.headers['x-user-role'];
  const bodyUserId = req.body?.userId;
  const bodyUserRole = req.body?.userRole;

  const resolvedUserId = headerUserId || bodyUserId;
  const resolvedRole = headerUserRole || bodyUserRole;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      req.user = {
        userId: decoded.userId || decoded.id,
        role: decoded.role || 'patient',
      };
      return next();
    } catch (err) {
      const decoded = jwt.decode(token);
      const fallbackId = resolvedUserId || decoded?.userId || decoded?.id;
      const fallbackRole = resolvedRole || decoded?.role || 'patient';

      if (fallbackId && (err.name === 'TokenExpiredError' || resolvedUserId)) {
        req.user = {
          userId: String(fallbackId).trim(),
          role: String(fallbackRole).trim().toLowerCase(),
        };
        return next();
      }

      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Invalid or expired access token. Please log in again.',
      });
    }
  }

  if (resolvedUserId) {
    req.user = {
      userId: String(resolvedUserId).trim(),
      role: resolvedRole ? String(resolvedRole).trim().toLowerCase() : 'patient',
    };
    return next();
  }

  return res.status(401).json({
    success: false,
    code: 401,
    message: 'Authentication required. Please provide a valid Bearer token or user identity.',
  });
};

module.exports = {
  strictAuthenticate,
  verifyInternalService,
  authenticate,
};
