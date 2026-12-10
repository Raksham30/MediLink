const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const getOtpTokenSecret = () =>
  crypto
    .createHmac('sha256', process.env.JWT_SECRET || 'fallback_otp_key_material')
    .update('medilink-login-otp-session-v1')
    .digest('hex');

/**
 * Generate a short-lived access token.
 * Payload is minimal: { userId, role } — no PII.
 */
const generateAccessToken = (userId, role) => {
  return jwt.sign({ userId, role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
  });
};

/**
 * Generate a long-lived refresh token.
 */
const generateRefreshToken = (userId, role) => {
  return jwt.sign({ userId, role }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  });
};

/**
 * Generate a purpose-bound pre-auth token for login OTP verification.
 * Signed with a derived key so it can never be accepted as an access token.
 */
const generateOtpSessionToken = (userId, challengeId, purpose = 'login_otp') => {
  return jwt.sign(
    { userId: String(userId), challengeId: String(challengeId), purpose },
    getOtpTokenSecret(),
    { expiresIn: '10m' }
  );
};

const verifyOtpSessionToken = (token, expectedPurpose = 'login_otp') => {
  const decoded = jwt.verify(token, getOtpTokenSecret());
  if (!decoded || decoded.purpose !== expectedPurpose || !decoded.userId || !decoded.challengeId) {
    throw new Error('Invalid OTP session token');
  }
  return decoded;
};

const generateRegistrationToken = (pendingId, email) => {
  return jwt.sign(
    { pendingId: String(pendingId), email: String(email), purpose: 'register_otp' },
    getOtpTokenSecret(),
    { expiresIn: '10m' }
  );
};

const verifyRegistrationToken = (token) => {
  const decoded = jwt.verify(token, getOtpTokenSecret());
  if (!decoded || decoded.purpose !== 'register_otp' || !decoded.pendingId || !decoded.email) {
    throw new Error('Invalid registration session token');
  }
  return decoded;
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateOtpSessionToken,
  verifyOtpSessionToken,
  generateRegistrationToken,
  verifyRegistrationToken,
};
