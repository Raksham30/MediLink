const rateLimit = require('express-rate-limit');
const { getAiConfig } = require('../config/env');

function createUserRateLimiters(overrides = {}) {
  const config = getAiConfig();
  const perMinuteMax = overrides.rateLimitPerMinute || config.rateLimitPerMinute;
  const perDayMax = overrides.rateLimitPerDay || config.rateLimitPerDay;

  const keyGenerator = (req) => {
    if (req.user && req.user.userId) {
      return `user:${req.user.userId}`;
    }
    return req.ip || 'anonymous';
  };

  const perMinuteLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: perMinuteMax,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    message: {
      success: false,
      code: 429,
      message: 'Too many AI requests. Please wait a minute before sending another message.',
    },
  });

  const perDayLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    max: perDayMax,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    message: {
      success: false,
      code: 429,
      message: 'Daily AI message limit reached. Please try again tomorrow.',
    },
  });

  return {
    perMinuteLimiter,
    perDayLimiter,
  };
}

const defaultLimiters = createUserRateLimiters();

module.exports = {
  createUserRateLimiters,
  aiPerMinuteLimiter: defaultLimiters.perMinuteLimiter,
  aiPerDayLimiter: defaultLimiters.perDayLimiter,
};
