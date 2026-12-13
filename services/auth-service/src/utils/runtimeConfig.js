const phoneProvider = () => (process.env.PHONE_VERIFICATION_PROVIDER || '').trim().toLowerCase() || 'mock';
const isProduction = () => process.env.NODE_ENV?.trim().toLowerCase() === 'production';

const getPhoneVerificationMode = () => {
  // No SMS integration is needed for the public demo. Reject even outstanding codes.
  if (process.env.DEMO_MODE === 'true') return 'disabled';
  if (phoneProvider() === 'mock') return isProduction() ? 'disabled' : 'simulated';
  return 'enabled';
};

const validateRuntimeConfig = () => {
  if (isProduction() && phoneProvider() === 'mock' && process.env.DEMO_MODE !== 'true') {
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
    provider: phoneProvider(),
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

const getLoginOtpConfig = () => {
  const expiryMinutes = Number(process.env.LOGIN_OTP_EXPIRY_MINUTES || 5);
  const maxAttempts = Number(process.env.LOGIN_OTP_MAX_ATTEMPTS || 5);
  const resendCooldownSeconds = Number(process.env.LOGIN_OTP_RESEND_COOLDOWN_SECONDS || 45);

  return {
    expiryMinutes: Number.isFinite(expiryMinutes) && expiryMinutes > 0 ? expiryMinutes : 5,
    maxAttempts: Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : 5,
    resendCooldownSeconds:
      Number.isFinite(resendCooldownSeconds) && resendCooldownSeconds >= 30 && resendCooldownSeconds <= 60
        ? resendCooldownSeconds
        : 45,
  };
};

const getSmtpConfig = () => {
  const host = (process.env.SMTP_HOST || '').trim();
  const service = (process.env.SMTP_SERVICE || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || '').trim() || (user ? `MediLink <${user}>` : '');

  return {
    host,
    service,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure,
    user,
    pass,
    from,
  };
};

module.exports = {
  getPhoneVerificationMode,
  validateRuntimeConfig,
  getOtpConfig,
  getEmailVerificationConfig,
  getLoginOtpConfig,
  getSmtpConfig,
};
