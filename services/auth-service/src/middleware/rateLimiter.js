const rateLimit = require('express-rate-limit');

/**
 * Rate limiter for auth endpoints (login, register).
 * 15 requests per 15-minute window per IP address.
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false,  // Disable the `X-RateLimit-*` headers
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.',
    code: 429,
  },
});

/**
 * Rate limiter for login OTP verification attempts.
 * 15 attempts per 15-minute window per IP address.
 */
const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP verification attempts. Please try again later.',
    code: 429,
  },
});

/**
 * Rate limiter for login OTP resend requests.
 * 6 resend requests per 15-minute window per IP address.
 */
const otpResendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP resend requests. Please wait before trying again.',
    code: 429,
  },
});

module.exports = { authLimiter, otpVerifyLimiter, otpResendLimiter };
