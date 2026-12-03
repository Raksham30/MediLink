const rateLimit = require('express-rate-limit');

const consultationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    code: 429,
    message: 'Too many requests. Please wait a moment before trying again.',
  },
});

module.exports = {
  consultationLimiter,
};
