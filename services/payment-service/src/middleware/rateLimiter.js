const rateLimit = require('express-rate-limit');

/**
 * Rate limiter for sensitive payment order & verification endpoints.
 * Disabled in NODE_ENV=test so automated suites run deterministically.
 */
const paymentLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    code: 429,
    message: 'Too many payment requests. Please wait a moment before trying again.',
  },
});

module.exports = {
  paymentLimiter,
};
