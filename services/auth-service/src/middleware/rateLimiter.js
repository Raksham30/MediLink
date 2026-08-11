const rateLimit = require('express-rate-limit');

/**
 * Rate limiter for auth endpoints (login, register).
 * 10 requests per 15-minute window per IP address.
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false,  // Disable the `X-RateLimit-*` headers
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.',
    code: 429,
  },
});

module.exports = { authLimiter };
