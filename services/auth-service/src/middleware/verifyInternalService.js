const crypto = require('crypto');

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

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

module.exports = { verifyInternalService };
