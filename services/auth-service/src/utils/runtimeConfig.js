const validateRuntimeConfig = () => {
  const nodeEnv = (process.env.NODE_ENV || 'development').toLowerCase();
  const phoneProvider = (process.env.PHONE_VERIFICATION_PROVIDER || 'mock').toLowerCase();

  if (nodeEnv === 'production' && phoneProvider === 'mock') {
    throw new Error(
      'FATAL: PHONE_VERIFICATION_PROVIDER=mock is strictly forbidden when NODE_ENV=production. Configure a real SMS/OTP provider.'
    );
  }
};

const getOtpConfig = () => {
  const expiryMinutes = Number(process.env.OTP_EXPIRY_MINUTES || 5);
  const maxAttempts = Number(process.env.OTP_MAX_ATTEMPTS || 5);
  const resendCooldownSeconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);

  return {
    provider: (process.env.PHONE_VERIFICATION_PROVIDER || 'mock').toLowerCase(),
    expiryMinutes: Number.isFinite(expiryMinutes) && expiryMinutes > 0 ? expiryMinutes : 5,
    maxAttempts: Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : 5,
    resendCooldownSeconds:
      Number.isFinite(resendCooldownSeconds) && resendCooldownSeconds >= 0 ? resendCooldownSeconds : 60,
  };
};

const getEmailVerificationConfig = () => {
  const expiryMinutes = Number(process.env.EMAIL_VERIFICATION_EXPIRY_MINUTES || 30);
  const resendCooldownSeconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);

  return {
    provider: (process.env.EMAIL_VERIFICATION_PROVIDER || 'mock').toLowerCase(),
    expiryMinutes: Number.isFinite(expiryMinutes) && expiryMinutes > 0 ? expiryMinutes : 30,
    resendCooldownSeconds:
      Number.isFinite(resendCooldownSeconds) && resendCooldownSeconds >= 0 ? resendCooldownSeconds : 60,
  };
};

module.exports = {
  validateRuntimeConfig,
  getOtpConfig,
  getEmailVerificationConfig,
};
