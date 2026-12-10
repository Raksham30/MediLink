/**
 * Lightweight, dependency-free in-memory fixed-window rate limiter
 * matching the pattern used in payment-service.
 * Disabled in NODE_ENV=test so automated suites run deterministically.
 */
function createRateLimiter({ windowMs = 60 * 1000, max = 60, message } = {}) {
  const hits = new Map();

  return (req, res, next) => {
    if (process.env.NODE_ENV === 'test') {
      return next();
    }

    const now = Date.now();
    const key = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code: 429,
        message: message || 'Too many requests. Please wait a moment before trying again.',
      });
    }

    return next();
  };
}

const publicReviewLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many review requests. Please wait a moment before trying again.',
});

const reportReviewLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many report submissions. Please wait a moment before trying again.',
});

module.exports = {
  createRateLimiter,
  publicReviewLimiter,
  reportReviewLimiter,
};
