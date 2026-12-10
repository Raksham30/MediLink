const rateLimit = require('express-rate-limit');

const uploadReportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 429,
    message: 'Too many report upload attempts. Please wait a few minutes and try again.',
  },
});

module.exports = {
  uploadReportLimiter,
};
